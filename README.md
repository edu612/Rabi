<div align="center">

<img src="public/bloom.png" width="72" height="72" alt="Logo de Rabi">

# Rabi

Una isla dinámica para Windows. Ten a mano la música, la agenda y las cosas que estás usando.

[Descargar Rabi para Windows](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe) · [Reportar un problema](https://github.com/edu612/Rabi/issues/new)

<img src="docs/images/estante.png" width="590" alt="Isla flotante con un aviso de actualización de ejemplo en el Estante de trabajo">

</div>

## Formas de la isla

| Al borde | Flotante |
| :---: | :---: |
| <img src="docs/images/centro-al-borde.png" width="440" alt="Centro de control de Rabi unido al borde superior"> | <img src="docs/images/centro-flotante.png" width="440" alt="Centro de control de Rabi flotando debajo del borde superior"> |

Cambia la forma en **Configuración → Apariencia → Forma de la isla**.

## Instalar Rabi

1. Abre [Releases](https://github.com/edu612/Rabi/releases/latest) y descarga **Rabi.exe** para Windows de 64 bits.
2. Ejecuta el instalador. La carpeta predeterminada es Archivos de programa. Puedes elegir otra ruta en la primera instalación.
3. Abre Rabi y recorre la guía. La isla aparece arriba, en el centro de la pantalla.

Pasa el cursor por encima de la isla y haz clic para abrirla. Usa las flechas para cambiar de panel. Si prefieres que se oculte al estorbar, activa **Inteligente** en **Configuración → Notch**. En **Apariencia → Forma de la isla** puedes alternar entre **Al borde** e **Isla flotante**.

## Qué puedes hacer

- **Controla lo que ya suena en Windows.** Mira la carátula y ajusta la reproducción desde la isla. El mezclador permite cambiar el volumen de cada aplicación por separado.
- **Ajusta el equipo.** Abre el Centro de control para gestionar Wi‑Fi, Bluetooth, volumen y brillo. El control de brillo depende de lo que permita la pantalla.
- **Organiza tus pendientes.** Usa el calendario, el temporizador y los recordatorios. Los paneles se pueden ocultar desde **Configuración → Notch**.
- **Consulta Google Calendar.** Revisa los eventos de hoy y de los próximos siete días, abre sus detalles y únete con el enlace de Google Meet cuando esté disponible. Puedes activar avisos en los ajustes del calendario. Para conectar tu cuenta por primera vez, importa un cliente OAuth de escritorio de Google Cloud.
- **Recoge archivos y texto.** Arrastra elementos al Estante de trabajo y vuelve a sacarlos cuando los necesites. En **Momentos** puedes guardar una selección de ventanas y archivos para retomarla después.
- **Edita capturas y extrae texto.** Desde el Estante puedes previsualizar el recorte mientras arrastras, cambiar el tamaño y guardar una copia en PNG o JPG. Rabi puede leer texto en español e inglés directamente en tu PC.
- **Encuentra tus descargas.** La isla avisa cuando un archivo termina de descargarse en la carpeta Descargas de Windows. Abre el aviso para encontrar el archivo o llevarlo al Estante.
- **Abre el chat sin cambiar de ventana.** Adjunta fotos o documentos y recupera tus conversaciones en Rabi. Los modos **ChatGPT con plan** y **Codex Gratis** tienen historiales separados y usan los límites de su cuenta. Codex Gratis requiere una instalación local compatible con ese modo.

- **Consulta notificaciones y privacidad.** Activa las notificaciones de Windows desde el Estante para abrir la app de origen o descartar el aviso. Los puntos de la isla indican qué apps usan la cámara o el micrófono.
- **Recupera lo que copiaste.** Activa el historial del portapapeles en el Estante para buscar textos e imágenes o fijarlos.
- **Envía archivos al móvil.** Usa el botón QR de un archivo del Estante. En la misma red Wi-Fi, escanea el código y pulsa **Descargar**.

## Actualizaciones

Rabi busca versiones nuevas cada diez minutos mientras está abierto. Cuando encuentra una, verás un punto verde junto a **Estante de trabajo** en el Centro de control. Abre el Estante y pulsa **Ver actualización** para llegar a **Configuración → Acerca de → Actualizaciones**. Rabi verifica la firma del paquete antes de instalarlo en la misma carpeta, con tus ajustes.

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

