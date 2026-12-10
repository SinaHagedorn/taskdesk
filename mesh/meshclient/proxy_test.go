package meshclient

// The local proxy's own parts without a mesh (docs/mesh.md, "Requests and the connection"): the 502 it answers says
// whether anything went out, and a listener the phone took away comes back on the same address.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"sync/atomic"
	"testing"
	"time"
)

func TestProxyErrorSaysWhetherAnythingWentOut(t *testing.T) {
	for _, c := range []struct {
		err  error
		want string
	}{
		{dialError{errors.New("taskdesk is not on the mesh (yet)")}, "unreachable"},
		{fmt.Errorf("wrapped: %w", dialError{errors.New("i/o timeout")}), "unreachable"},
		{io.ErrUnexpectedEOF, "broken"},
		{errors.New("connection reset by peer"), "broken"},
	} {
		w := httptest.NewRecorder()
		proxyError(w, httptest.NewRequest("POST", "/api/tasks", nil), c.err)
		if w.Code != http.StatusBadGateway || w.Header().Get(ErrorHeader) != c.want {
			t.Fatalf("%v: got %d %q, want 502 %q", c.err, w.Code, w.Header().Get(ErrorHeader), c.want)
		}
	}
}

// A real reverse proxy: a dial that fails the way dial does (a dialError) answers 502 "unreachable"; a server that
// took the request and dropped the connection answers 502 "broken".
func TestProxyAnswersThroughTheTransport(t *testing.T) {
	var got atomic.Int32
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.Add(1)
		conn, _, _ := w.(http.Hijacker).Hijack()
		conn.Close() // took it, answered nothing
	}))
	defer up.Close()
	target, _ := url.Parse(up.URL)
	for _, c := range []struct {
		name string
		dial func(ctx context.Context, network, addr string) (net.Conn, error)
		want string
	}{
		{"no path", func(context.Context, string, string) (net.Conn, error) { return nil, dialError{errors.New("no path yet")} }, "unreachable"},
		{"dropped", (&net.Dialer{}).DialContext, "broken"},
	} {
		rp := httputil.NewSingleHostReverseProxy(target)
		rp.Transport = &http.Transport{DialContext: c.dial, DisableKeepAlives: true}
		rp.ErrorHandler = proxyError
		w := httptest.NewRecorder()
		rp.ServeHTTP(w, httptest.NewRequest("POST", "/api/tasks", nil))
		if w.Code != http.StatusBadGateway || w.Header().Get(ErrorHeader) != c.want {
			t.Fatalf("%s: got %d %q, want 502 %q", c.name, w.Code, w.Header().Get(ErrorHeader), c.want)
		}
	}
	if got.Load() != 1 {
		t.Fatalf("the server got %d requests, want 1 (none when there was no path)", got.Load())
	}
}

func TestProxyListensAgainOnTheSameAddress(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := ln.Addr().String()
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "ok") })}
	var done atomic.Bool
	go serve(srv, ln, done.Load, t.Logf)
	get := func() error {
		c := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
		r, err := c.Get("http://" + addr + "/")
		if err != nil {
			return err
		}
		defer r.Body.Close()
		if b, _ := io.ReadAll(r.Body); string(b) != "ok" {
			return fmt.Errorf("answer %q", b)
		}
		return nil
	}
	if err := get(); err != nil {
		t.Fatal(err)
	}
	// The phone takes the socket away (iOS while the app sleeps): the listener fails under the server.
	ln.Close()
	deadline := time.Now().Add(3 * time.Second)
	for {
		if err = get(); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the proxy did not come back on %s: %v", addr, err)
		}
		time.Sleep(20 * time.Millisecond)
	}
	// Closed for good: it stays closed.
	done.Store(true)
	srv.Close()
	time.Sleep(200 * time.Millisecond)
	if get() == nil {
		t.Fatal("the proxy answered after Close")
	}
}
