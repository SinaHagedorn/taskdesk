// Where the phone app comes from (docs/RELEASING.md, "Update channels"). One place for the web (GetPhoneApp.tsx shows
// them as QR codes, so nobody copies a link to the phone) and the server (server/track.ts).

/** The iPhone app's public TestFlight beta (it is not on the App Store yet). */
export const TESTFLIGHT_PUBLIC = 'https://testflight.apple.com/join/5MjGPRa6';
/** Google Play's open testing: the opt-in page. */
export const PLAY_OPT_IN = 'https://play.google.com/apps/testing/dev.taskdesk.mobile';
/** The Android app's Google Play page. */
export const PLAY_STORE = 'https://play.google.com/store/apps/details?id=dev.taskdesk.mobile';
