# A NixOS virtual machine with the module: the app starts without a screen, and the rule of the keyboard is in place.
{
  testers,
  module,
}:

testers.runNixOSTest {
  name = "zsa-helper";

  nodes.machine =
    { pkgs, ... }:
    {
      imports = [ module ];
      programs.zsa-helper.enable = true;
      # As a desktop does, for the app to keep its settings.
      programs.dconf.enable = true;
      environment.systemPackages = [
        pkgs.desktop-file-utils
        pkgs.glib.bin
        pkgs.xvfb-run
      ];
      users.users.tester.isNormalUser = true;
      virtualisation.memorySize = 2048;
    };

  testScript = ''
    machine.wait_for_unit("multi-user.target")
    share = "/run/current-system/sw/share"

    with subtest("the rule of the keyboard is in place, and right"):
        machine.succeed("udevadm verify --no-style /etc/udev/rules.d/70-zsa-helper.rules")

    with subtest("its entry in the list of apps is right"):
        machine.succeed(f"desktop-file-validate {share}/applications/dev.ajmasia.ZsaHelper.desktop")
        machine.succeed(f"test -f {share}/icons/hicolor/scalable/apps/dev.ajmasia.ZsaHelper.svg")

    with subtest("it starts with its overlay, and quits well"):
        status, output = machine.execute(
            "timeout 300 runuser -u tester -- env HOME=/home/tester xvfb-run -a dbus-run-session -- bash ${../start-app.sh} 2>&1"
        )
        print(output, machine.succeed("cat /tmp/app.log"))
        assert status == 0, "the app did not start, or did not quit well"
  '';
}
