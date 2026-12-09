//go:build !android && !ios && !darwin

package meshclient

// Elsewhere the node reads the default route from the system itself.
func setDefaultRoute(string, string) {}
