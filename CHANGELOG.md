# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A flake with the package and a module for NixOS.
- A package for Arch, built from the repository with `makepkg`.
- The base layer comes back when the keyboard is plugged in again. Without power, the keyboard forgets it and starts on the first one. Nothing is saved on the
  keyboard, and it can be switched off. It needs recent firmware, which says its layer on connecting.
- The base layer of the overlay, the one on which it hides, can be chosen for each layout. By default, it is the one the keyboard rests on.
- The overlay shows on the screen in use, the one where the pointer is when it appears. The main screen, or always the same one, can still be chosen.
- A button to go back to the default position and screen of the overlay. Status also tells the base layer and the version of the app.
- Preferences in the order of the macOS app: General, Layers, Appearance and Status. Opacity and size are sliders, and the overlay shows while Appearance is in use. The Quit
  button only shows when the icon of the top bar is not there to quit the app.
- An icon in the top bar, dimmed while the keyboard is not connected. Its menu tells the state of the keyboard, with a coloured dot, and the active layer, pins the overlay, opens the
  preferences and quits the app; a double click opens the preferences. It can also show the active layer, with the icon or alone, or be hidden. GNOME
  only shows it with the AppIndicator extension, and the preferences say so when it is missing.
- A package for Debian 13 and later. It gives access to the Voyager without more steps than plugging it in again.
- An app that finds the ZSA Voyager and shows how it is: connected, missing, without permission to read
  it, with firmware not built by Oryx, or another ZSA keyboard, which is not supported. It reconnects by itself after unplugging the
  keyboard, flashing it or suspending the computer.
- The Oryx layout flashed on the keyboard is loaded and saved, so it works without a network afterwards.
  The window shows its name, revision, Navigator and active layer, and can download it again. When Oryx
  cannot be reached, it uses Keymapp's copy or an older revision, and says when it is out of date.
- Holding a layer key shows an overlay with what every key does on that layer, with the labels of Oryx and
  the shape of the Voyager. It appears after 150 ms, hides 300 ms after letting go, never takes the focus,
  lets clicks through, and shows over full-screen apps and on every workspace. It needs XWayland.
- Pressed keys light up on the overlay, which can be switched off in the window: other X11 apps
  could see which keys are lit while the overlay is visible. The Navigator lights up while
  its layer is on, and the keys of Caps Lock and Num Lock show a green light while they are on.
- *Super + Alt + K* pins the overlay from any app, and unpins it. While pinned, it follows every layer, the base
  one included, so everything you type lights up. It hides while the screen is locked. The desktop asks to allow
  the shortcut the first time, and the window shows its keys and lets you choose others.
- The window has the preferences: the delays of the overlay, whether it shows on its own, the layers that never
  show it for each layout, its opacity and size, and showing only the keys, without the panel.
- The overlay can go to six positions, and to another screen, which is remembered. While that screen is not
  connected, the overlay shows on the main one.
- *Open at login* starts the app in the background. It is off by default.
- The base layer is the one the keyboard rests on, so a layout can have one for each system.
- It goes on running when its window is closed. Opening it again shows the window, and *Quit* stops it.
