//go:build darwin || ios

package meshclient

import "tailscale.com/net/netmon"

// On Apple systems the app tells the node the interface NWPathMonitor reports (inside the app's sandbox the routing
// table can be stale), as the Tailscale app does.
func setDefaultRoute(ifName, _ string) {
	if ifName != "" {
		netmon.UpdateLastKnownDefaultRouteInterface(ifName)
	}
}
