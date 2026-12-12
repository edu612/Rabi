# Política de privacidad de Rabi

Última actualización: 12 de diciembre de 2026.

Rabi es una aplicación de escritorio para Windows mantenida por [Eduardo Alvarez (edu612)](https://github.com/edu612). Esta política describe los datos que usa la aplicación, dónde se guardan y cuándo se envían fuera del equipo.

## Datos que se usan en el equipo

- Rabi guarda localmente sus preferencias, recordatorios, elementos del Estante, historial del portapapeles y conversaciones. El Estante puede conservar archivos, imágenes, texto y rutas que agregues. El historial del portapapeles puede incluir textos e imágenes copiados en Windows. Los historiales de los dos modos de chat se guardan por separado.
- Para mostrar las notificaciones de Windows, Rabi puede leer la aplicación de origen, el título y el contenido cuando Windows le concede permiso. Para los indicadores de cámara y micrófono, consulta el estado de uso que reporta Windows. Estos indicadores no graban audio ni video.
- La edición de imágenes, el reconocimiento de texto y la conversión de documentos se realizan en el equipo. Al compartir un archivo por QR, Rabi ofrece ese archivo temporalmente por HTTP en la red local a quien tenga el enlace del QR. Puedes detener la transferencia desde Rabi.

## Servicios externos

- **Chat.** Si conectas tu cuenta y envías un mensaje, Rabi o el cliente local de Codex envían a OpenAI la solicitud, el contexto de la conversación y los adjuntos incluidos en el envío. La conexión también puede consultar la información de cuenta, los modelos disponibles y el uso. El inicio de sesión ocurre con OpenAI. Rabi protege la sesión y los historiales que almacena con la protección de datos de Windows. Consulta la [política de privacidad de OpenAI](https://openai.com/policies/privacy-policy/).
- **Google Calendar.** Si conectas tu cuenta, Rabi solicita permiso de solo lectura para consultar eventos de tu calendario principal. Usa datos como el título, el horario, la ubicación, la descripción y los enlaces del evento para mostrar la agenda y sus avisos. Si usas la dirección privada iCal, Rabi la envía a Google al consultar ese calendario. Las credenciales de la conexión y la dirección iCal se protegen en el equipo con la protección de datos de Windows. Rabi usa estos datos para las funciones de calendario. El proyecto no los vende ni los usa para publicidad y Rabi no los envía a servicios de IA. Consulta la [política de privacidad de Google](https://policies.google.com/privacy) y la [política de datos de las API de Google](https://developers.google.com/terms/api-services-user-data-policy).
- **Clima.** Cuando el widget está activo, Rabi puede usar la ubicación que autorices en Windows, la ciudad que elijas o una ubicación aproximada obtenida consultando ipapi.co o ip-api.com. Rabi consulta a Open-Meteo con las coordenadas para obtener el pronóstico. Puedes desactivar el widget en la configuración de la isla. [Open-Meteo](https://open-meteo.com/) · [ipapi.co](https://ipapi.co/privacy/) · [ip-api.com](https://ip-api.com/docs/legal)
- **Actualizaciones y recursos.** Rabi consulta GitHub para buscar actualizaciones, el sitio de Bloom para obtener avisos y Google Fonts para cargar tipografías. Los proveedores pueden recibir datos técnicos habituales de una conexión de red, como tu dirección IP. Puedes desactivar la instalación automática de actualizaciones desde la configuración.

## Controles y eliminación de datos

Puedes cerrar sesión en el chat, borrar conversaciones, desconectar Google Calendar y quitar elementos del Estante desde Rabi. Desconectar el calendario elimina la conexión local. También puedes retirar el acceso de la aplicación desde [las conexiones de tu cuenta de Google](https://myaccount.google.com/connections). Eliminar una conversación local actúa sobre la copia de Rabi. Para consultar o eliminar datos que procese un proveedor, usa los controles de tu cuenta en ese servicio.

Al desinstalar Rabi puedes elegir si quieres conservar sus ajustes y datos locales. Los archivos que hayas exportado a otra carpeta se administran desde Windows. Para preguntas sobre esta política, contacta a [edu612 en GitHub](https://github.com/edu612). Evita compartir datos personales en incidencias públicas.
