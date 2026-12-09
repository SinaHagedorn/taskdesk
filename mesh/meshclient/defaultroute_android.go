//go:build android

package meshclient

import "tailscale.com/net/netmon"

// Android's sandbox hides the routing table from the node: the app tells it the default interface and gateway from
// its ConnectivityManager callback, as the Tailscale app does.
func setDefaultRoute(ifName, gateway string) {
	netmon.UpdateLastKnownDefaultRouteInterface(ifName) // "" = no network
	if gateway != "" {
		netmon.UpdateLastKnownDefaultGateway(gateway)
	}
}
