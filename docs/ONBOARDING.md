# First-time setup

The existing `overlay` webview hosts Rabi's walkthrough of the live desktop.
The seven pages cover the welcome, the Island, its visibility, Command Center,
the ChatGPT panel, preferences, and a finish screen. An opaque card keeps
the same dimensions throughout and follows the selected appearance.
Curved arrows point toward the live Island from outside the card. On
smaller layouts with less space at the edge, the arrows sit inside the card.
Their bounds are included in the native window region so they remain visible.

The Island is temporarily revealed during its introduction, including in Smart or
Peek mode. The visibility page uses normal hiding so mode changes can be tested live.
Leaving the introduction or closing the walkthrough restores normal hiding.

New installations select Island **Fixed**. Startup and automatic
updates remain explicit choices when a release feed is available. Replay loads
the current configuration.

Open **Settings → General → Welcome to Rabi → Open setup** to replay it.
All choices apply immediately: visibility uses the normal settings/event path,
startup uses the autostart plugin, and automatic updates use the persisted updater
preference. Failed changes leave the selected value unchanged and show an error.
Skipping or closing the walkthrough keeps choices already applied.

The compact Dark/Light/Adaptive Color choice also applies immediately. Replaying
setup preserves an existing Custom or Adaptive Accent theme until another mode is
explicitly selected. Adaptive Color seeds saturation and brightness from the Windows
accent, matching Settings. Custom Color remains available in Settings.
The walkthrough points to the Settings shortcut in Command Center.
The chat page covers sign-in, attachments, history and usage through an
illustrative preview. It leaves sign-in to the Chat panel.

Content fades out in place before changing pages. The card moves using a transform,
without resizing, and new text fades in without vertical movement. The window region
covers its travel path during motion and tightens afterward. Reduced motion removes
both the movement and fades; keyboard focus never scrolls the outgoing text.

## Lifecycle

`onboarding.json` in Tauri's app configuration directory stores only
`{"completed": true|false}`. It is independent of the application version,
`bloom-first-run`, settings import/reset, and the startup/update splash.

At backend startup, before the settings cache is initialized:

- An existing settings file migrates to completed, avoiding an unsolicited wizard
  for existing users after an upgrade.
- A fresh installation writes pending immediately. If setup is interrupted,
  creating settings later does not accidentally mark it completed.
- A pending installation opens setup after the normal splash. Upgrading a
  completed installation only plays the existing version splash.

The overlay takes keyboard focus while setup is open and reports the panel bounds
as its native window region. Outside the panel, the desktop remains accessible.
On dismissal it returns to the HUD's normal click-through behavior and restores
the preceding foreground window when available.

## Manual verification

1. Run `bun run tauri dev`, open Settings, and use **Open setup**.
2. Follow the live Island introduction, check its visibility selector, save
   preferences, and finish. Verify the chosen mode applies and the temporary
   reveal ends when leaving the introduction.
3. Replay setup and confirm it reflects the saved choices. Close with Escape and
   confirm keyboard focus returns to the desktop and the island stays usable.
4. Check a smaller screen and Windows scaling above 100%, including larger Rabi
   scaling. Verify buttons and guide cards remain visible.
5. On a clean Windows user/profile, verify automatic setup runs once after the
   splash and does not recur after completion or an application version change.
