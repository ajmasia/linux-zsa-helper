# Spike: el overlay en GNOME Wayland y en otros escritorios

- **Issue:** #1
- **Fecha:** 2026-12-28
- **Veredicto:** ✅ Viable en GNOME Wayland con GTK4, TypeScript y GJS, sin ayudante nativo ni dependencias nuevas.
- **Probado en:** un GNOME Shell headless, con comprobaciones automáticas, y la sesión real del autor, a ojo.

## Pregunta

¿Puede una app GTK4 mostrar un overlay siempre encima, sin tomar el foco y que deje pasar los clics en
GNOME Wayland? ¿Basta con GJS? ¿Qué se usa en los demás escritorios?

## Qué funciona en GNOME

Mutter no admite layer-shell, y GTK4 no permite colocar una ventana ni mantenerla encima. La ventana del
overlay funciona como cliente X11, a través de XWayland:

1. La app arranca el overlay con `GDK_BACKEND=x11` y crea la ventana sin mostrarla (`realize`).
2. Antes de mostrarla, la marca como *override-redirect*: el gestor de ventanas no la administra, así que no
   recibe el foco, no sale en Alt+Tab y queda en la capa más alta.
3. La coloca con una petición `ConfigureWindow`, en píxeles de X11: posición lógica × `get_scale_factor()`.
4. `Gdk.Surface.set_input_region` con una región vacía deja pasar los clics. Hay que repetirlo en cada `layout`.

Los pasos 2 y 3 son dos peticiones del protocolo X11. GJS no puede llamar a Xlib, pero sí escribirlas en el
socket del servidor con Gio: son unas 80 líneas, sin binarios.

## Resultados

GNOME Shell 48.7, GTK 4.18.6 y GJS 1.82.3 en Debian 13, con dos monitores virtuales de 1920x1080. Los clics y
las teclas los genera un dispositivo virtual de Clutter y los registran dos apps de prueba, una Wayland y otra X11.

| Criterio | 1 y 1 | 1,74 y 1,74 | 1,74 y 1 | 1,74 sin escalado nativo |
|---|---|---|---|---|
| Encima de ventanas Wayland y X11 | ✅ | ✅ | ✅ | ✅ |
| No toma el foco, y se sigue escribiendo debajo | ✅ | ✅ | ✅ | ✅ |
| Los clics lo atraviesan | ✅ | ✅ | ✅ | ✅ |
| Posición y tamaño pedidos, también en el segundo monitor | ✅ | ✅ | ✅ | ✅ |
| Nítido (en capturas) | ✅ | ✅ | ✅ | ⚠️ algo borroso |
| Fondo transparente, fuera de Alt+Tab y del dock | ✅ | ✅ | ✅ | ✅ |
| Encima de una app Wayland a pantalla completa | ✅ | ✅ | ✅ | ✅ |
| En otro espacio de trabajo | ✅ | ✅ | ✅ | ✅ |
| Ocultar y volver a mostrar, sin perder sitio ni foco | ✅ | ✅ | ✅ | ✅ |

Controles: un clic sin overlay llega a la app, y un overlay que no vacía su región de entrada falla justo en
las comprobaciones de clics.

**Sesión real** (2026-12-28, GNOME 48.7 con la pantalla del portátil a 1,75 y un monitor externo a 1): el autor abrió el panel de ejemplo dos
veces, la segunda en el monitor externo, y dio por buenos la posición encima de las ventanas, la nitidez, el foco, los
clics y Alt+Tab.

## Límites

- **Nitidez con escala fraccionaria:** depende de la opción experimental `xwayland-native-scaling` de Mutter.
  Sin ella, GNOME amplía la ventana y el texto sale algo borroso.
- **XWayland es obligatorio en GNOME.** Sin él, la app debe avisar en vez de mostrar una ventana normal.
- **`win.realize()` no sirve en GJS:** llama al método de `Gtk.Native`. Hay que usar
  `Gtk.Widget.prototype.realize.call(win)`.
- **Un proceso usa un solo backend de GDK.** Si las preferencias han de ser Wayland nativo, el overlay va en
  otro proceso.

## Otros escritorios (sin probar)

Según la documentación de [gtk4-layer-shell](https://github.com/wmww/gtk4-layer-shell):

| Escritorio | Mecanismo | Estado |
|---|---|---|
| Sway y otros basados en wlroots | gtk4-layer-shell | Documentado, sin probar |
| KDE Plasma en Wayland | gtk4-layer-shell | Documentado, sin probar |
| Hyprland | gtk4-layer-shell | Implementa el protocolo; el README no lo nombra. Sin probar |
| Sesión X11 | El mismo que en GNOME | Esperable, sin probar |

Con un lenguaje como GJS, la biblioteca se tiene que cargar antes que `libwayland-client`, con `LD_PRELOAD`: lo
haría el lanzador de la app, y solo en esos escritorios.

## Dependencias

| | Debian 13 | Arch | nixpkgs 26.05 |
|---|---|---|---|
| GTK4 | 4.18.6 | 4.24.2 | 4.22.5 |
| GJS | 1.82.3 | 1.90.2 | 1.88.1 |
| libadwaita | 1.7.6 | 1.10.0 | 1.9.4 |
| libsoup 3 | 3.6.5 | 3.8.2 | 3.8.0 |
| gtk4-layer-shell (opcional) | 1.0.4 | 1.3.0 | 1.3.0 |
| XWayland | 24.1.6 | 26.1.0 | 24.1.15 |

Existen en las tres. Solo se han ejecutado las versiones de Debian. Ubuntu 24.04 trae GTK 4.14.5, más antiguo que
lo probado.

## Arquitectura recomendada

- **TypeScript + GJS + GTK4/libadwaita**, como estaba previsto. No hacen falta ni GTK3 ni Rust.
- **Dos procesos:** el overlay, con el backend que toque, y las preferencias, con el nativo del escritorio.
- **Una interfaz para colocar el overlay** con dos implementaciones, X11 y layer-shell, elegida al arrancar.
- **El núcleo sin GTK**, a partir del de la extensión de GNOME: protocolo, layouts, etiquetas y geometría.
