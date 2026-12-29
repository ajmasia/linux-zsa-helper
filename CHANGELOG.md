# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.1] - 2026-12-29

### Fixed

- **The overlay was still in the screenshots** taken with a plain key, as GNOME freezes the screen as soon as it is pressed. *Open the
  screenshot tool from here*, in *General*, makes its shortcut go through the app, which hides the overlay first. It works with any
  keyboard, and changes nothing on the Voyager. It is off by default, as it changes that shortcut in the settings of GNOME while the
  app is open.

## [0.2.0] - 2026-12-29

### Added

- **Screenshots without the overlay.** It hides at once, also when it is pinned, when a key of the Voyager presses a shortcut of GNOME for a
  screenshot, or one of yours that runs a tool for it. A pinned overlay comes back after 3 seconds, and a layer when it changes. If it
  is still there, give that key something to do when held in Oryx. *Hide when taking a screenshot* switches it off.
- **A key to see a hidden layer.** A key of your choice shows for a moment a layer that never does on its own, such as the one of the
  Navigator. Choose it in *Layers* by pressing it on the Voyager. Each layout has its own.
- **Dragging the overlay.** With *Move by dragging*, in *Appearance*, it goes anywhere, also to another screen, and its place is remembered. The
  overlay takes the clicks meanwhile, so it is off by default. *Reset* undoes it.

## [0.1.0] - 2026-12-29

The first version.

### Added

- **The overlay.** Holding a layer key shows what every key does on that layer, with the labels of Oryx and the shape of the Voyager. It
  appears after 150 ms, hides 300 ms after letting go, never takes the focus, lets clicks through, and shows over full-screen apps and on every
  workspace. It needs XWayland.
- **Pinning.** *Super + Alt + K* pins the overlay from any app, and unpins it. While pinned, it follows every layer, the base one included, so
  everything you type lights up. It hides while the screen is locked. The desktop asks to allow the shortcut the first time, and the preferences
  let you choose other keys.
- **Pressed keys** light up on the overlay, which can be switched off: other X11 apps could see which keys are lit while the overlay is
  visible. The Navigator lights up while its layer is on, and the keys of Caps Lock and Num Lock show a green light while they are on.
- **The base layer** is the one the keyboard rests on, so a layout can have one for each system, or one that you choose. It comes back when the
  keyboard is plugged in again, as without power the keyboard forgets it and starts on the first one. Nothing is saved on the keyboard, and it can
  be switched off. It needs recent firmware, which says its layer on connecting.
- **Your layout.** The Oryx layout flashed on the keyboard is loaded and saved, so it works without a network afterwards, and it can be
  downloaded again. When Oryx cannot be reached, it uses Keymapp's copy or an older revision, and says when it is out of date.
- **The keyboard.** The app finds the ZSA Voyager and tells how it is: connected, missing, without permission to read it, with firmware not
  built by Oryx, or another ZSA keyboard, which is not supported. It reconnects by itself after unplugging the keyboard, flashing it or
  suspending the computer.
- **An icon in the top bar**, dimmed while the keyboard is not connected. Its menu tells the state of the keyboard, with a coloured dot, and the
  active layer, pins the overlay, opens the preferences and quits the app. It can also show the active layer, with the icon or alone, or be
  hidden. GNOME only shows it with the AppIndicator extension, and the preferences say so when it is missing.
- **Preferences**: the delays of the overlay, whether it shows on its own, the layers that never show it for each layout, its opacity and size,
  showing only the keys, its position out of six, and its screen: the one in use, the main one, or always the same one. *Open at login* starts the
  app in the background.
- **Packages** for Debian 13 and later and for Arch, and a flake with a module for NixOS. They give access to the Voyager without more steps than
  plugging it in again.

[Unreleased]: https://github.com/ajmasia/linux-zsa-helper/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/ajmasia/linux-zsa-helper/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/ajmasia/linux-zsa-helper/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/ajmasia/linux-zsa-helper/releases/tag/v0.1.0
