# Windows tray in Command Center

## Automated checks

- `cargo test --locked` covers tray discovery helpers, GUID/UID identity,
  overflow label matching, and rejection of zero-area registry entries.
- `cargo test --locked live_tray_icons_resolve_and_support_click -- --ignored --nocapture`
  is a read-only live check against the current Windows desktop. It opens the
  overflow, resolves every live app icon, and asserts each icon exposes the
  click pattern. It does not activate apps or open native menus.

Native context menus are owned by each tray app. Opening every menu
automatically can trigger app actions and cannot run reliably in CI, so the
interaction matrix below is manual.

## Interaction matrix

Test each icon kind that is present on the machine:

| Icon kind | Example | Expected |
| --- | --- | --- |
| Classic app, UID identity | Windhawk | Left-click activates; right-click opens its menu |
| Classic app, GUID identity | Discord, Vanguard | Left-click activates; right-click opens its menu |
| Packaged/UWP app | AMD Software | Left-click activates; right-click opens its menu |
| Multiple icons for one app | NVIDIA Settings + GPU status | Each tile has its own tooltip and opens its own icon |
| Promoted icon | Any icon shown outside the overflow | Same behavior as an overflow icon |
| Tray-only app | Windhawk while its window is closed | Its icon stays available while the app is in the Windows tray |
| Stale registry entry | Old NVIDIA/uninstalled entries | Must not appear in the popup |

For every icon:

- [ ] Single click activates the icon and closes the popup.
- [ ] Double click closes the popup after the first click. Rabi sends one native
      activation per tile click.
- [ ] Right-click opens the app's native menu at the icon, and choosing an item
      works.
- [ ] Escape closes the popup and returns focus to the app that was focused
      before opening it.
- [ ] Clicking anywhere outside the popup closes it and does not leave the
      popup intercepting clicks.

## Popup behavior

- [ ] The tray panel opens inside Command Center. The back button restores
      the volume, brightness, and other controls.
- [ ] It stays on-screen at non-100% Rabi scale and in light, dark, custom, and
      adaptive themes.
- [ ] With an empty tray, the panel shows an empty state and the back button
      still returns to the controls.
