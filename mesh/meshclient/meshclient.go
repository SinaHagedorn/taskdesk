// Package meshclient is the Taskdesk network inside the apps: a userspace WireGuard node (tsnet) that joins the
// server's own coordination server (Headscale, run by scripts/server/mesh.sh) and a small local proxy to the
// Taskdesk server on that network. The desktop app (cmd/taskdesk-net) and the phone apps (package mobile) use it;
// no Tailscale app, account or system VPN is needed.
//
// The proxy listens on 127.0.0.1 only and forwards to exactly one address on the mesh (the server's name and port).
// Every request must carry the per-start secret (header X-Taskdesk-Net, or the cookie of the same name the proxy sets
// on the first request that brings it), so another local process or a web page in the person's browser cannot use
// the person's mesh identity. Host must be the proxy's own address (no DNS rebinding). The server sees the request as
// coming from this device's node and names its person from the node's user, as with Tailscale.
package meshclient

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strings"
	"time"

	"tailscale.com/envknob"
	"tailscale.com/logtail"
	"tailscale.com/tsnet"
)

func init() {
	// tsnet uploads its debug logs to log.tailscale.com by default. The Taskdesk network is the server's own: nothing
	// of it goes to Tailscale's servers.
	logtail.Disable()
	envknob.SetNoLogsNoSupport()
}

// Header and cookie that carry the per-start secret.
const SecretName = "X-Taskdesk-Net"

// Config of one node.
type Config struct {
	ControlURL string // https://<server's public mesh host> (the Headscale it runs)
	AuthKey    string // a one-time join key from the join code; empty once the node is registered (StateDir keeps it)
	StateDir   string // where the node keeps its keys; one folder per server
	Hostname   string // the device's name on the mesh, e.g. "janiks-macbook"
	Target     string // the server on the mesh, "taskdesk.mesh.internal:80"
	Listen     string // the local proxy, default "127.0.0.1:0"
	Logf       func(format string, args ...any)
}

// Node is a running mesh node with its local proxy.
type Node struct {
	ts     *tsnet.Server
	ln     net.Listener
	http   *http.Server
	Addr   string // "127.0.0.1:<port>"
	Secret string // must come with every proxied request
}

// Start brings the node up (registers it with AuthKey the first time) and opens the local proxy.
func Start(ctx context.Context, cfg Config) (*Node, error) {
	if cfg.ControlURL == "" || cfg.StateDir == "" || cfg.Target == "" {
		return nil, errors.New("meshclient: ControlURL, StateDir and Target are required")
	}
	if u, err := url.Parse(cfg.ControlURL); err != nil || (u.Scheme != "https" && !loopbackHTTP(u)) {
		// Plain http only to this machine itself (tests): the control connection must be TLS.
		return nil, fmt.Errorf("meshclient: the control URL must be https: %q", cfg.ControlURL)
	}
	if _, _, err := net.SplitHostPort(cfg.Target); err != nil {
		return nil, fmt.Errorf("meshclient: target %q: %w", cfg.Target, err)
	}
	logf := cfg.Logf
	if logf == nil {
		logf = func(string, ...any) {}
	}
	ts := &tsnet.Server{
		Dir:        cfg.StateDir,
		Hostname:   cfg.Hostname,
		ControlURL: cfg.ControlURL,
		AuthKey:    cfg.AuthKey,
		Logf:       logf,
		UserLogf:   logf,
	}
	upCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if _, err := ts.Up(upCtx); err != nil {
		ts.Close()
		return nil, fmt.Errorf("meshclient: joining the mesh: %w", err)
	}
	listen := cfg.Listen
	if listen == "" {
		listen = "127.0.0.1:0"
	}
	if h, _, err := net.SplitHostPort(listen); err != nil || !net.ParseIP(h).IsLoopback() {
		ts.Close()
		return nil, fmt.Errorf("meshclient: the proxy listens on loopback only, not %q", listen)
	}
	ln, err := net.Listen("tcp", listen)
	if err != nil {
		ts.Close()
		return nil, err
	}
	n := &Node{ts: ts, ln: ln, Addr: ln.Addr().String(), Secret: newSecret()}
	n.http = &http.Server{Handler: n.handler(cfg.Target), ReadHeaderTimeout: 30 * time.Second}
	go n.http.Serve(ln)
	return n, nil
}

func loopbackHTTP(u *url.URL) bool {
	ip := net.ParseIP(u.Hostname())
	return u.Scheme == "http" && ip != nil && ip.IsLoopback()
}

func newSecret() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

// Close ends the proxy and the node.
func (n *Node) Close() error {
	n.http.Close()
	return n.ts.Close()
}

// NetworkChanged tells the node that the device's network changed (Wi-Fi to mobile data, another Wi-Fi), as the
// Tailscale apps do from the system's network callbacks: it checks the interfaces again, binds its sockets anew, finds
// its paths again and reconnects to the relay and the coordination server, while it keeps running with the same proxy
// address and secret. A phone's sandbox hides most network events from the node itself (Android: none at all), so
// without this call it stays on a network that is gone until it is restarted. ifName is the new default interface
// ("wlan0", "rmnet0", "en0", "pdp_ip0") and gateway its gateway (Android only), "" when not known.
func (n *Node) NetworkChanged(ifName, gateway string) {
	setDefaultRoute(ifName, gateway)
	if nm, ok := n.ts.Sys().NetMon.GetOK(); ok {
		nm.InjectEvent()
	}
}

// IP is the node's own mesh address (empty while it has none).
func (n *Node) IP() string {
	v4, _ := n.ts.TailscaleIPs()
	if v4.IsValid() {
		return v4.String()
	}
	return ""
}

func (n *Node) handler(target string) http.Handler {
	host, port, _ := net.SplitHostPort(target)
	origin := "http://" + host
	if port != "80" {
		origin = "http://" + target
	}
	self := "http://" + n.Addr
	rp := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.Out.URL.Scheme = "http"
			r.Out.URL.Host = target
			r.Out.Host = strings.TrimSuffix(target, ":80")
			// The server checks Origin against its own name: a request of the app's own page is the server's page.
			// Any other Origin (a foreign site) goes on unchanged and the server refuses it.
			if r.In.Header.Get("Origin") == self {
				r.Out.Header.Set("Origin", origin)
			}
			if ref := r.In.Header.Get("Referer"); strings.HasPrefix(ref, self+"/") || ref == self {
				r.Out.Header.Set("Referer", origin+strings.TrimPrefix(ref, self))
			}
			r.Out.Header.Del(SecretName)
			dropSecretCookie(r.Out)
			// Never let the device claim an identity: the server's serve sets these from the node.
			for k := range r.Out.Header {
				if strings.HasPrefix(strings.ToLower(k), "tailscale-") {
					r.Out.Header.Del(k)
				}
			}
		},
		Transport: &http.Transport{
			DialContext:           n.dial,
			ForceAttemptHTTP2:     false,
			MaxIdleConns:          16,
			IdleConnTimeout:       90 * time.Second,
			ResponseHeaderTimeout: 0,
		},
		FlushInterval: -1, // stream (server-sent events, long polls)
		ModifyResponse: func(res *http.Response) error {
			// Redirects to the server's own name stay on the proxy.
			if loc := res.Header.Get("Location"); strings.HasPrefix(loc, origin) {
				res.Header.Set("Location", self+strings.TrimPrefix(loc, origin))
			}
			return nil
		},
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != n.Addr {
			http.Error(w, "wrong host", http.StatusMisdirectedRequest)
			return
		}
		given := r.Header.Get(SecretName)
		if given == "" {
			if c, err := r.Cookie(SecretName); err == nil {
				given = c.Value
			}
		}
		if given == "" {
			// First page load of the desktop app: ?taskdesk-net=<secret> once, then a cookie for this origin.
			if q := r.URL.Query().Get("taskdesk-net"); q != "" && same(q, n.Secret) {
				http.SetCookie(w, &http.Cookie{Name: SecretName, Value: n.Secret, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
				u := *r.URL
				qs := u.Query()
				qs.Del("taskdesk-net")
				u.RawQuery = qs.Encode()
				http.Redirect(w, r, u.RequestURI(), http.StatusFound)
				return
			}
		}
		if !same(given, n.Secret) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		rp.ServeHTTP(w, r)
	})
}

// dial reaches a mesh name through the node's own peer list (the Go resolver does not know MagicDNS names).
func (n *Node) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	if net.ParseIP(host) == nil {
		ip, err := n.lookup(ctx, host)
		if err != nil {
			return nil, err
		}
		addr = net.JoinHostPort(ip, port)
	}
	return n.ts.Dial(ctx, network, addr)
}

func (n *Node) lookup(ctx context.Context, name string) (string, error) {
	lc, err := n.ts.LocalClient()
	if err != nil {
		return "", err
	}
	st, err := lc.Status(ctx)
	if err != nil {
		return "", err
	}
	want := strings.TrimSuffix(strings.ToLower(name), ".")
	for _, p := range st.Peer {
		dns := strings.TrimSuffix(strings.ToLower(p.DNSName), ".")
		short, _, _ := strings.Cut(dns, ".")
		if (dns == want || short == want) && len(p.TailscaleIPs) > 0 {
			return p.TailscaleIPs[0].String(), nil
		}
	}
	return "", fmt.Errorf("meshclient: %s is not on the mesh (yet)", name)
}

func same(a, b string) bool {
	return len(a) == len(b) && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func dropSecretCookie(r *http.Request) {
	cs := r.Cookies()
	if len(cs) == 0 {
		return
	}
	r.Header.Del("Cookie")
	for _, c := range cs {
		if c.Name != SecretName {
			r.AddCookie(c)
		}
	}
}
