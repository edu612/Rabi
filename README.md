<div align="center">

<img src="public/bloom.png" width="72" height="72" alt="Logo de Rabi">

# Rabi

Una isla dinámica para Windows. Controla lo que suena, sigue tu agenda y ten tus archivos a mano.

**[Descargar Rabi.exe](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe)** · [Ver novedades](https://github.com/edu612/Rabi/releases/latest) · [Reportar un problema](https://github.com/edu612/Rabi/issues/new)

</div>

## La isla en tu escritorio

| Al borde | Flotante |
| :---: | :---: |
| <img src="docs/images/centro-al-borde.png" width="440" alt="Centro de control de Rabi unido al borde superior"> | <img src="docs/images/centro-flotante.png" width="440" alt="Centro de control de Rabi flotando debajo del borde superior"> |

Pasa el cursor por la parte superior, abre la isla y usa las flechas para cambiar de panel. Elige **Al borde** o **Flotante** en **Configuración → Apariencia**. En modo **Inteligente**, la isla se recoge si una ventana se superpone.

## Archivos, documentos y móvil

| PDF e imágenes | Compartir por QR |
| :---: | :---: |
| <img src="docs/images/pdf-word.png" width="460" alt="Conversor de PDF a Word y aviso con la ubicación del archivo guardado"> | <img src="docs/images/qr-progreso.png" width="420" alt="Código QR para enviar un archivo al móvil con una barra de progreso"> |

- **Estante de trabajo.** Arrastra archivos y texto para tenerlos a mano. Recupera capturas desde el historial del portapapeles, recórtalas o copia texto directamente de ellas.
- **PDF e imágenes.** Une imágenes en un PDF, reduce su tamaño, convierte imágenes en lote o exporta PDF a Word. El Word conserva como imágenes las páginas con fotos o gráficos y deja editable el texto de las páginas simples. Al guardar, un aviso abre la carpeta de destino.
- **Envío por QR.** Comparte hasta **2 GB por archivo** con un celular conectado a la misma red Wi-Fi. Puedes seguir el progreso en la isla y reanudar desde el gestor de descargas del celular mientras el QR siga abierto.

## Controles, agenda y avisos

- **Centro de control.** Ajusta Wi-Fi, Bluetooth, volumen y brillo. El mezclador permite cambiar el volumen por aplicación y el reproductor controla lo que ya suena en Windows.
- **Agenda.** Consulta Google Calendar con tu cuenta o con su [dirección secreta iCal](https://support.google.com/calendar/answer/37648). También tienes calendario local, temporizador y recordatorios.
- **Notificaciones y privacidad.** La isla asoma al llegar un aviso. Puedes desactivarlos o pausarlos desde **Configuración → Notch**. Los indicadores de privacidad muestran cuando una app usa la cámara o el micrófono.
- **Chat.** Adjunta imágenes o documentos y consulta tu historial en Rabi. **ChatGPT con plan** y **Codex Gratis** tienen historiales separados y usan los límites de tu cuenta. El modo gratis requiere una instalación local compatible.

## Instalar y actualizar

1. Descarga [Rabi.exe para Windows de 64 bits](https://github.com/edu612/Rabi/releases/latest/download/Rabi.exe).
2. Ejecuta el instalador. La ubicación predeterminada es Archivos de programa y se puede cambiar durante la primera instalación.
3. Abre Rabi y sigue el tutorial. Puedes volver a verlo en **Configuración → Guía**.

| Tutorial interactivo | Configuración de notificaciones |
| :---: | :---: |
| <img src="docs/images/tutorial.png" width="445" alt="Tutorial de bienvenida de Rabi con fondo violeta"> | <img src="docs/images/notificaciones.png" width="445" alt="Configuración de Rabi para pausar notificaciones y elegir la duración"> |

Rabi busca actualizaciones cada diez minutos mientras está abierto. El punto verde junto a **Estante de trabajo** te lleva a la actualización. En **Configuración → Acerca de** puedes consultar las novedades de tu versión incluso después de instalarla.

[Política de privacidad](PRIVACY.md) · [Code signing policy](CODE_SIGNING.md)

## Desarrollar en Windows

Necesitas Bun, Rust, las herramientas de C++ de Visual Studio y WebView2.

```powershell
bun install --frozen-lockfile
bun run tauri dev
```

Rabi usa React y TypeScript para la interfaz y Tauri con Rust para integrarse con Windows. Consulta [Configuración](SETTINGS.md), [Traducciones](TRANSLATING.md) y [Publicar versiones](docs/PUBLICAR.md).

## Créditos

Rabi es un proyecto de [Mordecai-Edu62](https://github.com/edu612) basado en [Bloom](https://github.com/little-systems/bloom), de Sehajveer Singh. El proyecto se distribuye bajo la [GPL-3.0](LICENSE).
