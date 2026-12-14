#!/usr/bin/env bash
# Screenshots of the Android app on a running emulator (the Android workflow's `shots` job, reactivecircus/android-emulator-runner).
# Usage: scripts/android-shots.sh <apk> <out dir>. The app starts in its in-app demo (`--ez demo true`) and opens a page
# (`--es open <page>`); nothing leaves the emulator.
set -euo pipefail
apk="$1"; out="$2"
pkg=dev.taskdesk.mobile
mkdir -p "$out"
adb wait-for-device
adb install -r "$apk"
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0

shot() { adb shell screencap -p "/sdcard/$1.png"; adb pull "/sdcard/$1.png" "$out/$1.png" >/dev/null; }

visible() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null &&
    adb pull /sdcard/ui.xml "$out/ui.xml" >/dev/null &&
    grep -Fq "text=\"$1" "$out/ui.xml"
}

adb shell am force-stop "$pkg"
adb shell am start -n "$pkg/.MainActivity" --ez demo true --es open devices
for _ in $(seq 1 20); do
  visible "work-laptop" && break
  sleep 2
done
visible "work-laptop" || { echo "My devices did not load" >&2; exit 1; }
shot 1-environments-list

# The online and offline SSH machines appear farther down the same list.
size=$(adb shell wm size | tail -1 | tr -d '\r' | awk '{print $NF}')
width=${size%x*}
height=${size#*x}
for _ in $(seq 1 8); do
  visible "Not reachable" && break
  adb shell input swipe "$((width / 2))" "$((height * 3 / 4))" "$((width / 2))" "$((height / 2))" 450
done
visible "Not reachable" || { echo "Offline machine status did not appear" >&2; exit 1; }
shot 2-environments-machines
rm -f "$out/ui.xml"
