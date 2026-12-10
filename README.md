<div align="center">

<img src="public/bloom.png" width="72" height="72" alt="Logo de Rabi">

# Rabi

Una isla dinámica para Windows. Ten a mano la música, la agenda y las cosas que estás usando.

[Descargar Rabi para Windows](https://github.com/edu612/Rabi/releases/latest) · [Reportar un problema](https://github.com/edu612/Rabi/issues/new)

<img src="docs/images/estante.png" width="590" alt="Isla flotante con un aviso de actualización de ejemplo en el Estante de trabajo">

</div>

## Instalar Rabi

1. Abre [Releases](https://github.com/edu612/Rabi/releases/latest) y descarga **Rabi-Setup.exe** para Windows x64.
2. Ejecuta el instalador. Puedes elegir la carpeta al instalarlo por primera vez.
3. Abre Rabi y recorre la guía. La isla aparece arriba, en el centro de la pantalla.

Pasa el cursor por encima de la isla y haz clic para abrirla. Usa las flechas para cambiar de panel. Si prefieres que se oculte al estorbar, activa **Inteligente** en **Configuración → Notch**. En **Apariencia → Forma de la isla** puedes alternar entre **Al borde** e **Isla flotante**.

## Qué puedes hacer

- **Controla lo que ya suena en Windows.** Mira la carátula y ajusta la reproducción desde la isla. El mezclador permite cambiar el volumen de cada aplicación por separado.
- **Ajusta el equipo.** Abre el Centro de control para gestionar Wi‑Fi, Bluetooth, volumen y brillo. El control de brillo depende de lo que permita la pantalla.
- **Organiza tus pendientes.** Usa el calendario, el temporizador y los recordatorios. Puedes conectar Google Calendar si tienes configurado un cliente OAuth de escritorio. Los paneles se pueden ocultar desde **Configuración → Notch**.
- **Recoge archivos y texto.** Arrastra elementos al Estante de trabajo y vuelve a sacarlos cuando los necesites. En **Momentos** puedes guardar una selección de ventanas y archivos para retomarla después.
- **Abre el chat sin cambiar de ventana.** Adjunta fotos o documentos y recupera tus conversaciones en Rabi. Los modos **ChatGPT con plan** y **Codex Gratis** tienen historiales separados y usan los límites de su cuenta. Codex Gratis requiere una instalación local compatible con ese modo.

## Actualizaciones

Cuando haya una nueva versión, Rabi te avisará en la isla y dejará el aviso en el **Estante de trabajo**. Desde allí puedes abrir **Configuración → Acerca de → Actualizaciones**. Rabi verifica la firma del paquete antes de instalarlo en la misma carpeta, con tus ajustes.

Si instalaste una versión de prueba anterior al canal público, usa el Setup de Releases una vez para conectar tu instalación a las actualizaciones.

## Desarrollar en Windows

Necesitas Bun, Rust, las herramientas de compilación de C++ de Visual Studio y WebView2.

```powershell
bun install --frozen-lockfile
bun run tauri dev
```

Rabi usa React y TypeScript para la interfaz, y Tauri con Rust para integrarse con Windows. Las opciones están documentadas en [SETTINGS.md](SETTINGS.md). También puedes consultar las guías de [traducciones](TRANSLATING.md) y [publicación de versiones](docs/PUBLICAR.md).

Para reportar un fallo, ayuda mucho adjuntar una captura, indicar la versión de Rabi y explicar cómo reproducirlo. Si el problema tiene que ver con la isla, incluye también la forma y el modo que tienes activos.

## Créditos

Rabi es un proyecto de [Mordecai-Edu62](https://github.com/edu612) basado en [Bloom](https://github.com/little-systems/bloom), de Sehajveer Singh. El proyecto se distribuye bajo la [GPL-3.0](LICENSE).

