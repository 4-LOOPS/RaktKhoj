# Rakt Radar responsive QA · Amplify release 43

Production build passed. Amplify reported SUCCEED. The live HTML, JavaScript, CSS and service worker returned HTTP 200 and matched the tested build. The application JavaScript matches release 42 byte for byte. Rollback archive available locally at web/qa-42.zip.

## Coverage

The inventory below counts distinct screens and workflow states, including local samples. It excludes language changes and repeated visits. 18 states were inspected out of 19 identified targets. This is a lower bound on the site inventory. Signed-in staff access was limited to hospital onboarding. The standalone Family dashboard had no visible live entry point.

- Live (6) — home, hospital selection, staff sign-in, hospital onboarding, Donor dashboard, Donor edit.
- Local practice (2) — hospital staff desk and donor registration.
- Local simulation (10) — city selection, hospital hub, blood group selection in English and Hindi, request details, approval and outreach, donor inbox, willingness and screening, bridge, results and proof.
- Blocked (1) — independent live Family dashboard.

Automated suites passed 541 backend and 15 frontend tests, 556 total and 0 failures. The frontend suite passed again after restoring the local build's public donor sign-in settings. No real requests or messages were sent.

## Browser checks

In-app browser with simulated viewport sizes in CSS pixels. Post-release checks covered home, hospital selection, Donor dashboard and edit across all 41 sizes (164 combinations). No width mismatches or horizontal overflow flags on those checks. Other screens received partial live or local coverage. No console errors or warnings in the post-release test tab. Network verification covered the four published files above. A full API traffic audit was not performed.

320×568, 360×640, 360×740, 375×667, 375×812, 360×800, 390×844, 393×852, 393×873, 412×915, 414×896, 428×926, 430×932, 480×960, 540×720, 600×960, 717×512, 600×1024, 768×1024, 800×1280, 820×1180, 834×1194, 1024×1366, 1024×600, 1024×768, 1280×720, 1280×800, 1366×768, 1440×900, 1536×864, 1600×900, 1680×1050, 1920×1080, 1920×1200, 2560×1440, 2560×1600, 3440×1440, 3840×2160, 667×375, 899×600, 1100×700.

## Findings

One shared layout defect fixed in web/src/style.css. Side padding continued growing after the container stopped growing. At 3440×1440 the Donor grid went from 375 to 1160 px. At 3840×2160 it went from 0 to 1160 px. Three columns now measure about 371 px each. The cap also covers the Hospital desk, inbox, results and role navigation. Narrow forms retain their previous padding. Screenshot crops were inspected during testing and are not archived. A decorative element on the sample hospital link triggered an overflow check without visible control clipping. No other functional defect was confirmed.

| Area | Tested | Issues found | Fixed | Status |
|---|---|---|---|---|
| Home | Live layout | 0 | — | PASSED |
| Mobile, tablet, laptop | Simulated widths | 0 confirmed | — | PASSED |
| Desktop and Donor dashboard | Live | Collapsing grid | Yes | FIXED AND VERIFIED |
| Hospital desk | Local practice | Shared padding | Yes | FIXED AND VERIFIED |
| Hospital staff operations | Live onboarding only | Membership required | — | BLOCKED |
| Family dashboard | Live entry unavailable | Access unresolved | — | BLOCKED |
| Forms | Live layout and sample submission | 0 confirmed | — | PASSED |
| Splash and animation frame timing | No performance trace | Unknown | — | NOT TESTED |
| Notifications | No real delivery | Unknown | — | NOT TESTED |
| PWA install and offline operation | Service worker file verified only | Unknown | — | NOT TESTED |
| Accessibility | Basic visual clipping and keyboard interaction only | Full audit outstanding | — | NOT TESTED |
| Lighthouse before and after | No scores collected | Unknown | — | NOT TESTED |

Physical devices, independent Safari, Firefox and Chrome runs, browser zoom, screen readers and real-world animation performance remain unverified. These results do not certify every device or production workflow.
