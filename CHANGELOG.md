# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- An app that finds the ZSA Voyager and shows how it is: connected, missing, without permission to read
  it, with firmware not built by Oryx, or another ZSA keyboard, which is not supported. It reconnects by itself after unplugging the
  keyboard, flashing it or suspending the computer.
- It goes on running when its window is closed. Opening it again shows the window, and *Quit* stops it.
