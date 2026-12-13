<div align="center">

<img src="public/bloom.png" width="84" height="84" alt="Logo de Rabi">

# Rabi

Una isla dinámica para Windows con controles rápidos, música, agenda y un Estante para tus archivos.

**[Descargar para Windows x64](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe)** · [Última versión](https://github.com/edu612/Rabi/releases/latest) · [Reportar un problema](https://github.com/edu612/Rabi/issues/new)

[Demostración](#rabi-en-acción) · [Funciones](#qué-puedes-hacer) · [Compartir por QR](#compartir-por-qr) · [Desarrollo](#desarrollo-en-windows)

</div>

## Rabi en acción

<div align="center">

<a href="docs/media/rabi-isla.mp4"><img src="docs/media/rabi-isla.gif" width="800" alt="Demostración de Rabi al abrir los controles rápidos y el Estante desde la isla"></a>

<strong><a href="docs/media/rabi-isla.mp4">Ver la demostración en MP4</a></strong> · 18 segundos

</div>

El video muestra los controles de Windows, el Estante, el refugio y la mascota flotando sobre el escritorio.

## Instalar y actualizar

1. Descarga [Rabi.exe](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe), ejecútalo y sigue el tutorial inicial.
2. Lleva el puntero a la isla y haz clic para abrirla. Elige **Al borde** o **Flotante** en **Configuración → Apariencia**.
3. Si instalaste Rabi desde GitHub, puedes buscar actualizaciones en **Configuración → Acerca de**. Allí también quedan las novedades de la versión instalada.

## Qué puedes hacer

| Controles rápidos | Estante de trabajo |
| :---: | :---: |
| <img src="docs/images/centro-flotante.png" width="360" alt="Centro de control de Rabi en modo flotante"> | <img src="docs/images/estante.png" width="360" alt="Estante de Rabi con accesos a archivos y herramientas"> |
| Ajusta brillo, Wi-Fi, Bluetooth y volumen por aplicación. | Arrastra archivos o texto, recupera capturas y abre tus herramientas de documentos. |

- **PDF e imágenes.** Comprime PDF, convierte imágenes por lote, extrae texto de capturas o exporta un PDF a Word.
- **Agenda y música.** Consulta el calendario local o Google Calendar, programa recordatorios y controla la reproducción de Windows.
- **Avisos y privacidad.** Consulta las notificaciones y ve cuándo una aplicación usa la cámara o el micrófono.
- **Chat opcional.** Usa ChatGPT con plan o Codex Gratis. Cada modo tiene su propio historial.

### La mascota

Elige conejo, gato o robot en el **Refugio de la mascota**. La puedes tener junto al reloj o flotando sobre el escritorio. Baila con la música, reacciona al temporizador y acompaña la actividad de Codex, Claude Code y OpenCode cuando activas sus integraciones.

<details>
<summary>Ver el modo flotante</summary>

<img src="docs/images/mascota-flotante.png" width="680" alt="Mascota de Rabi en modo flotante y controles de tamaño">

</details>

## Compartir por QR

1. Arrastra un archivo de hasta 2 GB al **Estante de trabajo**. Pasa el puntero sobre su tarjeta y pulsa el icono **Compartir por QR**.
2. Conecta el móvil a la misma red local que la PC. La PC también puede estar conectada por cable al mismo router.
3. Escanea el QR con la cámara, abre el enlace y toca **Descargar** en la página de Rabi. El progreso en la isla empieza al iniciar la descarga. El código inicial dura 10 minutos.

La sección de QR en **Configuración → Guía** es una demostración del envío.

Si la página no abre, comprueba que el móvil esté en la red principal del router y que Windows permita a Rabi recibir conexiones en esa red privada de confianza. [Cómo funcionan los permisos de entrada de Firewall de Windows](https://learn.microsoft.com/windows/security/operating-system-security/network-security/windows-firewall/rules)

<details>
<summary>Ver el progreso de una descarga al móvil</summary>

<img src="docs/images/qr-progreso.png" width="460" alt="Panel de compartir por QR de Rabi mostrando el progreso de una descarga">

</details>

## Desarrollo en Windows

Rabi usa React y TypeScript para la interfaz y Tauri con Rust para integrarse con Windows. Instala Bun, Rust, las herramientas de C++ de Visual Studio y WebView2.

```powershell
bun install --frozen-lockfile
bun run tauri dev
```

[Configuración](SETTINGS.md) · [Traducciones](TRANSLATING.md) · [Publicar versiones](docs/PUBLICAR.md) · [Privacidad](PRIVACY.md) · [Firma](CODE_SIGNING.md)

## Créditos

Rabi es un proyecto de [Mordecai-Edu62](https://github.com/edu612) basado en [Bloom](https://github.com/little-systems/bloom), de Sehajveer Singh. [JaleXHolguin](https://github.com/JaleXHolguin) creó la mascota conejo y su demostración. Rabi se distribuye bajo la [GNU GPL v3](LICENSE).
