# Dédalo Integraciones - Gestión de Prospectos

Sitio estático de gestión de prospectos para **Guaymallén, Mendoza**: directorio de 550 comercios, ruta de visitas en 25 jornadas y el Panel de Administración de solo lectura.

## Direcciones

- Sitio: https://dedalo-integraciones.github.io/guaymallen/
- Panel de Administración: https://dedalo-integraciones.github.io/guaymallen/panel.html
- API (Cloudflare Worker): https://guaymallen-api.dedalointegraciones.workers.dev
- Repositorio privado de visitas: `dedalo-integraciones/guaymallen-visitas` (`visitas.json`)

## Contenido

| Archivo | Uso |
| --- | --- |
| `index.html` | Portada con accesos al directorio, la ruta y el panel |
| `Comercios_Guaymallen.html` | Directorio filtrable de los 550 comercios |
| `Ruta_Guaymallen.html` | Visor de las 25 jornadas, mapa, estados de visita y seguimiento |
| `panel.html` | Panel de Administración de solo lectura para administración |
| `datos-prospectos.json` | Catálogo de comercios que usa el panel |
| `isotipo-b.webp`, `comercios.svg`, `ruta.svg` | Logo e ilustraciones |
| `worker/` | Código fuente del Worker de Cloudflare (se despliega aparte con Wrangler) |

## Roles y acceso

- **Vendedor**: inicia sesión desde «Ruta de visitas». Puede leer y escribir el seguimiento de visitas. La sesión queda abierta en su dispositivo.
- **Administrador**: entra desde «Panel de Administración». Es **solo lectura**: el Worker rechaza cualquier escritura hecha con su sesión.
- **Sin sesión**: la ruta funciona en modo local (guarda en el dispositivo) y permite descargar un CSV de respaldo.

Las contraseñas no están en este repositorio ni en el HTML. Se guardan como hashes PBKDF2 en los secrets del Worker de Cloudflare (`SELLER_HASH`, `ADMIN_HASH`, `SESSION_SECRET` y `GITHUB_TOKEN`). El token de GitHub del Worker es un token fine-grained con permiso de contenidos solo sobre el repositorio privado de visitas.

## Cómo funciona el seguimiento

1. El vendedor registra estado, fecha de visita, producto ofrecido (Cuadra, Icaria o Ambos), próxima visita y observaciones.
2. Los cambios se guardan primero en el dispositivo y se encolan si no hay conexión.
3. Al iniciar sesión o al recuperar conexión, el sitio envía los cambios al Worker.
4. El Worker valida los datos, los combina con el archivo existente y los guarda en `visitas.json` del repositorio privado, usando la API de contenidos de GitHub.
5. El panel de administración consulta ese archivo a través del Worker (solo lectura) y muestra avance por estado, jornada, distrito y rubro, próximas visitas, actividad reciente y la tabla completa de comercios.

Estados comerciales: Pendiente, Visitado, Interesado, Volver, No interesado, Cerrado / Ausente y Cliente concretado.

## Mantenimiento

- Para cambiar las contraseñas, hay que generar hashes nuevos y actualizar los secrets `SELLER_HASH` y `ADMIN_HASH` del Worker; las sesiones abiertas se pueden invalidar cambiando `SESSION_SECRET`.
- Para rotar el acceso a GitHub, se reemplaza el secret `GITHUB_TOKEN` por un token fine-grained nuevo con permiso `Contents: Read and write` únicamente en `guaymallen-visitas`.
- El Worker está en `worker/` y se despliega con `wrangler deploy` desde esa carpeta. Los secretos se cargan con `wrangler secret put`.

## Alcance y fuentes

Las 25 jornadas cubren 21 distritos. Las jornadas 21, 23, 24 y 25 incluyen sectores con accesos rurales. La distancia estimada entre paradas excluye ida, regreso y recorridos a pie. Revisá accesos, giros permitidos y horarios antes de salir.

Catálogo de [Overture Maps Foundation](https://docs.overturemaps.org/attribution/) (Places, 2026-12-16.0, Meta y Microsoft). Se normalizaron datos comerciales y rubros. Se asignó el distrito según los [polígonos de IDE Mendoza](https://ide.mendoza.gov.ar/server/rest/services/Hosted/Distritos/FeatureServer/0). No hubo visitas presenciales ni llamadas. Las alertas indican ubicaciones que requieren confirmación. Solo se identifica WhatsApp si se encontró un enlace explícito al número.

Calles y cálculo de rutas: [© OpenStreetMap y colaboradores, ODbL](https://www.openstreetmap.org/copyright). Las trazas derivadas se incluyen en la ruta HTML.

Las sesiones duran 30 días. Abrí la ruta antes de perder la conexión. Usá dispositivos personales: el navegador conserva el registro local al salir. Los cambios entre dispositivos se resuelven por fecha de actualización. Los contadores de intentos usan un espacio KV independiente. El Worker usa la fecha de compatibilidad 2026-12-22, admitida por el entorno local.


## CDLA Permissive 2.0

Community Data License Agreement - Permissive - Version 2.0

This is the Community Data License Agreement - Permissive, Version 2.0 (the "agreement"). Data Provider(s) and Data Recipient(s) agree as follows:

1. Provision of the Data

1.1. A Data Recipient may use, modify, and share the Data made available by Data Provider(s) under this agreement if that Data Recipient follows the terms of this agreement.

1.2. This agreement does not impose any restriction on a Data Recipient's use, modification, or sharing of any portions of the Data that are in the public domain or that may be used, modified, or shared under any other legal exception or limitation.

2. Conditions for Sharing Data

2.1. A Data Recipient may share Data, with or without modifications, so long as the Data Recipient makes available the text of this agreement with the shared Data.

3. No Restrictions on Results

3.1. This agreement does not impose any restriction or obligations with respect to the use, modification, or sharing of Results.

4. No Warranty; Limitation of Liability

4.1. All Data Recipients receive the Data subject to the following terms:

THE DATA IS PROVIDED ON AN "AS IS" BASIS, WITHOUT REPRESENTATIONS, WARRANTIES OR CONDITIONS OF ANY KIND, EITHER EXPRESS OR IMPLIED INCLUDING, WITHOUT LIMITATION, ANY WARRANTIES OR CONDITIONS OF TITLE, NON-INFRINGEMENT, MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.

NO DATA PROVIDER SHALL HAVE ANY LIABILITY FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING WITHOUT LIMITATION LOST PROFITS), HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE DATA OR RESULTS, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.

5. Definitions

5.1. "Data" means the material received by a Data Recipient under this agreement.

5.2. "Data Provider" means any person who is the source of Data provided under this agreement and in reliance on a Data Recipient's agreement to its terms.

5.3. "Data Recipient" means any person who receives Data directly or indirectly from a Data Provider and agrees to the terms of this agreement.

5.4. "Results" means any outcome obtained by computational analysis of Data, including for example machine learning models and models' insights.
