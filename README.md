<div align="center">

<img src="public/bloom.png" width="76" height="76" alt="Logo de Rabi">

# Rabi

Una isla dinámica para Windows con tus controles, tu agenda y tus archivos siempre a mano.

**[Descargar para Windows x64](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe)** · [Novedades](https://github.com/edu612/Rabi/releases/latest) · [Reportar un problema](https://github.com/edu612/Rabi/issues/new)

</div>

## El conejo llega a Rabi

<div align="center">

<img src="docs/images/mascota-guia.png" width="760" alt="La demostración de la mascota conejo en la Guía de Rabi">

</div>

La mascota vive junto a la hora, baila con tu música y duerme cuando te alejas del equipo. También puedes dejarla flotar sobre el escritorio, arrastrarla y hacer clic para acariciarla.

En **Configuración → Notch → Mascota conejo** puedes cambiar dónde vive, ajustar su tamaño, fijarla o apagarla. En **Configuración → Guía → Mascota conejo** puedes probar cómo se mueve con una melodía original.

<details>
<summary>Ver los ajustes del modo flotante</summary>

<img src="docs/images/mascota-flotante.png" width="760" alt="Conejo dormido con el modo flotante y el control de tamaño en la Guía">

</details>

## Tu escritorio, en una isla

| Controles rápidos | Archivos al móvil |
| :---: | :---: |
| <img src="docs/images/centro-flotante.png" width="360" alt="Centro de control de Rabi flotando debajo del borde superior"> | <img src="docs/images/qr-progreso.png" width="360" alt="Código QR de Rabi para enviar un archivo al móvil y su progreso"> |
| Ajusta el brillo, el volumen por app, Wi-Fi y Bluetooth. | Envía hasta 2 GB por archivo a un celular en tu red Wi-Fi. |

- **Estante de trabajo.** Arrastra archivos y texto para tenerlos a mano. Recupera capturas del portapapeles, recórtalas o copia su texto.
- **PDF e imágenes.** Comprime PDF, convierte imágenes en lote o exporta un PDF a Word.
- **Agenda y reproducción.** Consulta tu calendario local o Google Calendar, configura recordatorios y controla lo que suena en Windows.
- **Avisos y privacidad.** Consulta notificaciones y ve cuándo una app usa la cámara o el micrófono.
- **Chat opcional.** Consulta ChatGPT con plan o Codex Gratis. Cada modo usa su propio historial.

## Instalar y actualizar

1. Descarga [Rabi.exe](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe) y ejecuta el instalador.
2. Abre Rabi y sigue el tutorial. Mueve el puntero al borde superior de la pantalla para abrir la isla. Puedes elegir **Al borde** o **Flotante** en **Configuración → Apariencia**.
3. Si instalaste Rabi desde GitHub, consulta las actualizaciones en **Configuración → Acerca de**. Rabi también las busca cada diez minutos mientras está abierto.

[Política de privacidad](PRIVACY.md) · [Política de firma](CODE_SIGNING.md)

## Desarrollar en Windows

Instala Bun, Rust, las herramientas de C++ de Visual Studio y WebView2. Rabi usa React y TypeScript para la interfaz y Tauri con Rust para integrarse con Windows.

```powershell
bun install --frozen-lockfile
bun run tauri dev
```

[Configuración](SETTINGS.md) · [Traducciones](TRANSLATING.md) · [Publicar versiones](docs/PUBLICAR.md)

## Créditos

Rabi es un proyecto de [Mordecai-Edu62](https://github.com/edu612) basado en [Bloom](https://github.com/little-systems/bloom), de Sehajveer Singh. [JaleXHolguin](https://github.com/JaleXHolguin) creó la mascota conejo y su demostración. Rabi se distribuye bajo la [GNU GPL v3](LICENSE).
