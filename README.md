<div align="center">

<img src="docs/images/logo.png" width="128" alt="The icon of the app: half a split keyboard">

# ZSA Helper for Linux

[![Version](https://img.shields.io/github/v/tag/ajmasia/linux-zsa-helper?sort=semver&label=version)](CHANGELOG.md)
[![CI](https://github.com/ajmasia/linux-zsa-helper/actions/workflows/ci.yml/badge.svg)](https://github.com/ajmasia/linux-zsa-helper/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/github/license/ajmasia/linux-zsa-helper)](LICENSE)
[![GNOME 48 or later](https://img.shields.io/badge/GNOME-48_or_later-4A86CF?logo=gnome&logoColor=white)](#requirements)
[![TypeScript on GJS](https://img.shields.io/badge/TypeScript-on_GJS-3178C6?logo=typescript&logoColor=white)](package.json)
[![ZSA Voyager](https://img.shields.io/badge/keyboard-ZSA_Voyager-1a1a1a)](https://www.zsa.io/voyager)

</div>

An app that shows a floating overlay with the characters of the **active layer** of your
[ZSA Voyager](https://www.zsa.io/voyager). It is meant to help while you learn your layers: hold a
layer key, or press a shortcut, and see what every key does right now.

It is the Linux counterpart of [ZSA Helper for macOS](https://github.com/ajmasia/macos-zsa-helper). It is
an app, not a GNOME Shell extension.

> [!IMPORTANT]
> **This is an unofficial, community project.** It is not affiliated with, endorsed by or supported by
> ZSA Technology Labs. Please do not ask ZSA for help with it: [open an issue here][issues]. See the
> [disclaimer](#disclaimer).

![The overlay showing a layer](docs/images/overlay-main.png)

## Features

- **Live layer overlay.** Reads the active layer straight from the keyboard and draws it with the
  Voyager's real geometry. It never takes focus, clicks go through it unless you want to drag it, and it also shows over
  full-screen apps.
- **Shows up when you need it.** It appears while you hold a layer key and fades out when you
  return to the base layer. `Super + Alt + K` pins it open.
- **Knows your base layer.** It is the one the keyboard rests on, so a layout can have one for each
  system. When the keyboard loses power, the app turns that layer on again.
- **Quiet layers.** Choose which layers show the overlay on their own, for example to keep the
  Navigator's layer from popping it up. A key of your choice shows them for a moment.
- **Your real layout.** The keyboard reports which Oryx layout and revision it runs. The app
  downloads that revision from Oryx and saves it, and follows along after flashing a new one.
- **Readable keys.** Hold actions appear under the tap action. Keys that fall through to the base
  layer are dimmed. Your custom Oryx labels are kept.
- **Key highlighting.** Every key you press lights up in its place.
- **Navigator support.** A ZSA Navigator, trackpad or trackball, appears next to its half and lights
  up while its layer is on.
- **Caps Lock and Num Lock.** Their keys show a green light while they are on.
- **Where you want it.** Six positions, on the screen in use or always on the same one, or drag it anywhere.
- **Out of your screenshots.** It hides when a key of the keyboard takes one.
- **Panel or just the keys.** *Show keys only* hides the panel behind the keys.
- **In the top bar.** An icon, the name of the active layer, or both, with a menu.

![Pressed keys highlighted on the overlay](docs/images/overlay-pressed.png)

![The overlay with Show keys only on](docs/images/overlay-keys-only.png)

## How it works

```
 ┌──────────────── ZSA Voyager (Oryx firmware) ─────────────────┐
 │  raw HID interface (usage page 0xFF60), not the typing one   │
 └──────┬───────────────────────────────────────────────────────┘
        │ 1. the app asks for the protocol and firmware versions, then pairs
        │ 2. the keyboard answers "aOa9o/nlzDl9" (flashed layout/revision)
        │ 3. from then on it reports layer changes and key presses (row, column)
        ▼
 ┌─────────────────────────── ZSA Helper ───────────────────────────────┐
 │ src/core        pure, tested logic: protocol, layouts, labels,       │
 │                 geometry, when the overlay shows and where           │
 │ src/app         the preferences (GTK 4, libadwaita) and the top bar  │
 │ src/overlay     the overlay, a process of its own on X11, as Wayland │
 │                 does not let an app stay on top                      │
 │                                                                      │
 │ The layout is loaded from:                                           │
 │   1) the saved copies   ~/.local/share/zsa-helper/layouts            │
 │   2) the Oryx API       https://oryx.zsa.io/graphql                  │
 │   3) Keymapp's copy, or an older revision, without a network         │
 └──────────────────────────────────────────────────────────────────────┘
```

**What it does not do:**

- It never listens to keyboards that are not from ZSA. What another ZSA keyboard says is dropped, as only the Voyager is
  supported.
- Key presses only light up keys, and show or hide the overlay: they are never saved, logged or sent anywhere, except for the place of the key that
  you choose to see a hidden layer. Other X11 apps could see which
  keys are lit while the overlay is on the screen, which *Light up pressed keys* switches off.
- It never changes the configuration of the keyboard. The only thing it does to it is turning the base
  layer on again, which saves nothing and can be switched off.
- It only reads your layout from Oryx, without your account.

## Requirements

- GNOME 48 or later. On Wayland, the overlay needs XWayland, which GNOME usually comes with. Other desktops have not been
  tried.
- A ZSA Voyager connected by USB and flashed with an [Oryx](https://configure.zsa.io) layout. Other
  keyboards, and firmware not built by Oryx, do not work.
- Network access the first time each layout revision is used. Afterwards it works offline.
- For the icon in the top bar, the extension
  [AppIndicator and KStatusNotifierItem Support](https://extensions.gnome.org/extension/615/appindicator-support/).
  Everything else works without it. Once it is installed, log out and in again, and turn it on in the app Extensions.

[Keymapp](https://www.zsa.io/flash) can stay open, and you do not need to have it installed.

## Install

Plug the keyboard in again after installing the app, so that it can be read.

### Debian 13 or later

Download the `.deb` of the [last version](https://github.com/ajmasia/linux-zsa-helper/releases/latest) and, in its folder:

```sh
sudo apt install ./zsa-helper_0.2.1_all.deb
```

Do the same with the file of a new version to update it. These are optional:

- `gnome-shell-extension-appindicator`, for the icon in the top bar. Turn it on as the [requirements](#requirements) say.
- `sqlite3`, to use Keymapp's copy of a layout when Oryx cannot be reached.

### Arch

```sh
git clone https://github.com/ajmasia/linux-zsa-helper.git
cd linux-zsa-helper/packaging/arch
makepkg -si
```

To update it, run `git pull` and `makepkg -si` again in that folder.

On Wayland, the overlay needs `xorg-xwayland`. These are optional:

- `xdg-desktop-portal-gnome`, to pin the overlay with a shortcut, and to open the screenshot tool from the app.
- `gnome-shell-extension-appindicator`, for the icon in the top bar. Turn it on as the [requirements](#requirements) say.
- `sqlite`, to use Keymapp's copy of a layout when Oryx cannot be reached.

### NixOS

Add the flake to the one of your system, and its module, which also gives access to the keyboard:

```nix
{
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  inputs.zsa-helper.url = "github:ajmasia/linux-zsa-helper";

  outputs = { nixpkgs, zsa-helper, ... }: {
    nixosConfigurations.my-computer = nixpkgs.lib.nixosSystem {
      system = "x86_64-linux";
      modules = [
        ./configuration.nix
        zsa-helper.nixosModules.default
        { programs.zsa-helper.enable = true; }
      ];
    };
  };
}
```

For the icon in the top bar, add `pkgs.gnomeExtensions.appindicator` to your packages, and turn it on as the [requirements](#requirements)
say.

To update it, run `nix flake update zsa-helper` and rebuild your system.

`nix run github:ajmasia/linux-zsa-helper` starts it without installing it. The keyboard can only be read if something else gives
access to it, such as the rules of ZSA, and it cannot open at login.

### Uninstall

Switch off *Open at login* and quit the app. Then, `sudo apt purge zsa-helper` in Debian, `sudo pacman -Rn zsa-helper` in Arch,
or take the module away in NixOS.

To remove also its settings and saved layouts:

```sh
dconf reset -f /dev/ajmasia/ZsaHelper/
rm -r ~/.local/share/zsa-helper
```

## Usage

- **Hold a layer key:** the overlay appears after 150 ms and hides 300 ms after you return to the base
  layer.
- **`Super + Alt + K`:** pins or unpins the overlay. GNOME asks to allow the shortcut the first time.
- **Top bar:** a click on the icon opens a menu with the state of the keyboard, pinning and the preferences. A
  double click opens the preferences.
- **Open the app again** from the list of apps: it shows the preferences. Closing them leaves the app running.

| Setting | Default |
|---|---|
| **General** | |
| Open at login | Off |
| Pin the overlay | `Super + Alt + K` |
| Show while a layer is held | On |
| Delay to show / to hide | 150 ms / 300 ms |
| Hide when taking a screenshot | On, for keys that press, tapped or held, a shortcut of GNOME for it, or one of yours whose command has *screenshot* |
| Open the screenshot tool from here | Off. When on, `Print` goes through the app, which changes that shortcut in the settings of GNOME while it is open |
| Bring back the base layer | On |
| **Layers** | |
| Base layer | Automatic: the one the keyboard rests on |
| Show these layers | All |
| Show a hidden layer for a moment | No key, 3 s |
| **Appearance** | |
| Opacity / size | 92 % / 100 % |
| Show keys only | Off |
| Light up pressed keys | On |
| Position | Bottom center, or *Custom* after dragging it |
| Screen | The one in use |
| Move by dragging | Off. When on, the overlay takes the clicks |
| Top bar | The icon. It can be the active layer, both, or nothing |

The layers are chosen for each Oryx layout.

## Troubleshooting

Start with the menu of the top bar, which says what is wrong. The **Status** tab of the preferences has
the details of the keyboard and its layout.

| Message | What to do |
|---|---|
| *Looking for your ZSA keyboard…* | Check the USB cable. The app reconnects by itself. |
| *No permission to read the …* | Plug the keyboard in again. The packages install the rule that it needs. |
| *The layout could not be loaded* | There is no saved copy and Oryx cannot be reached. Connect to the network, then use *Refresh Layout* in the menu. |
| *…, out of date* | An older revision is shown meanwhile. Same solution. |
| *This firmware is not an Oryx layout* | There is no layout to download. |
| *… is not supported, only the Voyager is* | Another ZSA keyboard is connected. |

- **There is no icon in the top bar:** GNOME only shows it with the AppIndicator extension. See the [requirements](#requirements).
- **The shortcut does nothing after changing its keys in the settings of GNOME:** log out and in again, or change them from the
  preferences of the app.
- **The overlay is still in a screenshot:** GNOME freezes the screen as soon as the key is pressed. Switch on *Open the screenshot tool from
  here* in the preferences: the shortcut goes through the app, which hides the overlay first. It is for the tool, `Print`, and not for the
  shortcuts that take the screenshot at once. If you have several for the tool, only the first one goes through the app. Opened in this way, the
  tool does not record videos: use the shortcut of GNOME for that.
- **`Print` does nothing after removing the app:** switch that off before removing it. If it is too late, give the shortcut back in the settings
  of GNOME: *Keyboard*, *View and Customize Shortcuts*, *Screenshots*.
- **Logs:** `journalctl --user -b | grep zsa-helper`. They have neither key presses nor layers.

**Known limitations:**

- Labels assume a US keyboard layout.
- Transparent keys show the base layer, and then the first one. Other layers in between are not known.
- With a fractional scale, the text of the overlay can look slightly blurred.
- The base layer is not brought back with firmware from before protocol 6. Flash the layout again from Oryx
  to update it.

## Development

It needs Node 24, [pnpm](https://pnpm.io), and GJS with GTK 4, libadwaita and libsoup 3.

| Command | What it does |
|---|---|
| `pnpm install` | Installs what the build needs |
| `pnpm start` | Builds the app and opens it |
| `pnpm test` | Tests. They need no keyboard |
| `pnpm test:shell` | Checks the app in headless GNOME Shells, isolated from the session |
| `pnpm lint`, `pnpm typecheck` | Style and types, as in CI |
| `pnpm deb` | Builds the package for Debian in `build/` |
| `nix build` | Builds the package for Nix |
| `scripts/screenshots.sh` | Draws the images of this page again |

| Path | Contents |
|---|---|
| `src/core/` | Logic, with no GTK: Oryx protocol, layouts, labels, geometry, visibility and placement |
| `src/app/`, `src/overlay/` | The app and its overlay |
| `src/device/`, `src/layout/` | The connection to the keyboard, and where layouts come from |
| `tests/`, `tests-gjs/`, `tests-shell/` | Tests of the logic, of what needs GJS, and of the app in GNOME |
| `packaging/` | The packages for Debian, Arch and NixOS |

Changes are in the [changelog](CHANGELOG.md), and versions follow
[Semantic Versioning](https://semver.org).

## Disclaimer

ZSA Helper is an independent project, made by a user of the Voyager. It has no relation with ZSA Technology
Labs, which has neither reviewed nor approved it. ZSA, Voyager, Navigator, Oryx and Keymapp are names of
ZSA and its products, and belong to their owner. They are only used here to say what the app works with.

The app talks to the keyboard with the protocol of ZSA's published firmware, and reads layouts from the public
Oryx API. Either can change without notice and stop it from working. It comes with no warranty, as its
[license](LICENSE) says.

For the official tools, see [zsa.io](https://www.zsa.io).

## License

[GPL-3.0-or-later](LICENSE)

[issues]: https://github.com/ajmasia/linux-zsa-helper/issues
