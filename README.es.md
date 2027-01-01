# Mattofessor

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español** · [Français](README.fr.md) · [Русский](README.ru.md)

Un asistente local para League of Legends en Windows y macOS que sustituye a Porofessor, sin Overwolf, sin anuncios y sin cuentas. Disponible en español, inglés, chino simplificado y tradicional, japonés, coreano, francés y ruso.

> Esta página explica cómo instalarlo y usarlo. Para desarrollar, compilar o publicar versiones, consulta el [README](README.md) en inglés.

<p align="center"><img src="docs/screenshots/ingame-panel.png" alt="Panel en partida" width="900"></p>
<p align="center"><sub>Los nombres de jugadores de las imágenes son inventados.</sub></p>

<!-- nav -->
**[Funciones](#funciones):** [Perfil](#perfil) · [Partida en curso](#partida-en-curso) · [Panel en partida](#panel-en-partida) · [Meta](#meta) · [Builds](#builds) · [Aumentos de ARAM: Caos](#aumentos-de-aram-caos) · [Notas del parche](#notas-del-parche) · [Puntuaciones](#puntuaciones) · [Teamfight Tactics](#teamfight-tactics) · [Pequeños detalles](#pequeños-detalles)  
[Instalación](#instalación) · [Actualizaciones](#actualizaciones) · [Idiomas](#idiomas) · [Opcional: clave de la API de Riot](#opcional-clave-de-la-api-de-riot) · [De dónde salen los datos](#de-dónde-salen-los-datos) · [Licencia](#licencia) · [Aviso legal](#aviso-legal)

## Funciones

### Perfil

La clasificación en solo/dúo y flexible (tuya o de cualquier Riot ID), clasificaciones anteriores, etiquetas, campeones más jugados, roles, maestría e historial de partidas, con los datos completos de los 10 jugadores de cada partida (objetos y oro, o daño infligido, recibido, mitigado y curación).

Abre **Análisis IA** en tus partidas normales o clasificatorias de la Grieta para ver en tu equipo la diferencia de oro, las muertes, las runas y los objetos. El [entrenador opcional](docs/DEVELOPMENT.md#test-the-post-game-review) solo envía el resumen y la conversación reciente a Ollama u OpenAI al generar un análisis o hacer una pregunta. OpenAI puede cobrar por las solicitudes.

<p align="center"><img src="docs/screenshots/profile.png" alt="Perfil e historial" width="900"></p>

### Partida en curso

Durante la selección de campeones analiza a tu equipo y, cuando empieza la partida, a todos (Arena incluida). De cada jugador muestra su clasificación y la más alta que ha tenido, si puede ser una cuenta secundaria, partidas, porcentaje de victorias, KDA y maestría con su campeón, el KDA de sus últimas 5 partidas y etiquetas (especialista, campeón fuerte, porcentaje de victorias, el tipo de campeón que más juega, grupo premade...). ARAM: Caos y ARAM se valoran solo con partidas de ese modo, sin las etiquetas de la Grieta del Invocador (rol, farmeo, muertes).

<p align="center"><img src="docs/screenshots/live-game.png" alt="Partida en curso" width="900"></p>

### Panel en partida

`Ctrl+Shift+M` lo muestra u oculta sobre el juego (elegido para no chocar con el `Ctrl+X` de Porofessor, así funcionan a la vez). También aparece solo en la pantalla de carga y se oculta cuando empieza la partida. `Ctrl+Shift+N` activa o desactiva los temporizadores de los hechizos de invocador enemigos (haz clic en un hechizo cuando lo usen). Los dos atajos solo funcionan durante una partida.

### Meta

Clasificaciones por rol de la Grieta del Invocador (porcentaje de victorias, de selección y de bloqueo) y porcentajes de victorias de campeones y aumentos en ARAM: Caos, por nivel de habilidad.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/aram-champions.png" alt="Niveles de campeones en ARAM: Caos"></td>
    <td width="50%"><img src="docs/screenshots/item-tiers.png" alt="Niveles de objetos"></td>
  </tr>
</table>

### Builds

Runas con fragmentos de estadísticas, hechizos, orden de habilidades, objetos iniciales, botas y objetos para la Grieta del Invocador (por rol) y para ARAM. Se importan al cliente con un clic, o solos al fijar el campeón. En ARAM: Caos la página de builds también ordena los aumentos del campeón. Al importar en ARAM: Caos se añade un conjunto de objetos por cada estilo de build, en el idioma del cliente. En la selección de campeones, cada campeón de tu equipo y del banquillo muestra su mejor estilo de build, y ves los tres mejores aumentos de tu campeón.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/builds-aram.png" alt="Build de ARAM: Caos con aumentos"></td>
    <td width="50%"><img src="docs/screenshots/builds-rift.png" alt="Build de la Grieta del Invocador"></td>
  </tr>
</table>

### Aumentos de ARAM: Caos

En la selección de campeones y en partida, los aumentos que conviene elegir y evitar con tu campeón, por rareza. Cuando se abren las cartas de aumentos, encima de cada una aparece el porcentaje de victorias de tu campeón con ella, y la mejor queda marcada. Las cartas se leen con el reconocimiento de texto propio de Windows, en el idioma del cliente o en inglés; no se guarda nada. Cada carta lleva además una letra de nivel, de S a D, según cuánto mejora a tu campeón, y el aumento en el que haces clic se recuerda y aparece en el panel en partida.

<p align="center"><img src="docs/screenshots/augment-cards.png" alt="Porcentajes sobre las cartas de aumentos" width="900"></p>
<p align="center"><sub>Las caras de las cartas están dibujadas para esta imagen; en partida los porcentajes aparecen sobre las cartas del propio juego.</sub></p>

### Notas del parche

Los cambios de los últimos 5 parches, con la Grieta del Invocador y ARAM: Caos por separado, tomados de las notas oficiales de Riot en español.

<p align="center"><img src="docs/screenshots/patch-notes.png" alt="Notas del parche" width="900"></p>

### Puntuaciones

Cada jugador de cada partida recibe una puntuación de rendimiento de 0,0 a 10,0 y un puesto (del 1.º al 10.º). El mejor del equipo ganador es el MVP y el mejor del perdedor, el SVP.

### Teamfight Tactics

Cambia el carril de League a TFT para ver las composiciones del parche actual, a partir de millones de partidas clasificatorias de TFT en los servidores de China: letras de nivel, puesto medio, porcentajes de top 4 y de victorias, y cuántas partidas hay detrás de cada cifra. Abre una composición para ver sus tableros en cada nivel, dónde se coloca cada unidad, los objetos y las estrellas de sus unidades, cómo le va en cada rango y en los últimos días, y sus aumentos por elección (solo puesto medio). Elige un rango, busca una unidad, un rasgo, un objeto o un aumento, y marca como favoritas las composiciones que te gusten. Las composiciones con muy pocas partidas se ocultan salvo que las pidas.

Unidades, Objetos, Rasgos y Aumentos tienen sus propias páginas: los mejores objetos y las builds completas de cada unidad, con un asistente de objetos que las reduce a los componentes que tienes, las composiciones en las que aparece y cómo le ha ido día a día; los mejores portadores y la receta de cada objeto; cada rasgo por tramos. Tendencias muestra qué composiciones y unidades suben o bajan. Algunas composiciones tienen una guía escrita: cuándo subir de nivel y hacer reroll, tableros iniciales de ejemplo, dificultad y consejos, escrita por nosotros y separada de las cifras. Las demás tienen un plan estándar.

Las herramientas funcionan sin cuenta: un creador de equipos con rasgos, objetos y aumentos que guarda tableros y los comparte como código, tus propias listas de niveles de composiciones (guardadas aquí, compartidas como código o como imagen), las tablas del set con probabilidades de la tienda, reserva de unidades, XP, oro y aumentos con sus fuentes, y la cuadrícula de recetas de objetos.

Durante una partida de TFT puede abrirse la tarjeta de referencia de la composición que hayas fijado; aparte de eso, Mattofessor no muestra nada: las normas de Riot para TFT no permiten el reconocimiento ni la ayuda en directo.

### Pequeños detalles

Mantén Tab en partida para ver el valor en objetos de cada equipo y la diferencia. Ajusta la opacidad de las ventanas en partida y fija los temporizadores de hechizos en su sitio.

## Instalación

1. Abre la página **Releases** de este repositorio (a la derecha en GitHub) y descarga `Mattofessor_x.y.z_x64-setup.exe` de la última versión. No uses "Download ZIP": eso es el código fuente.
2. Ejecútalo. Como el instalador no tiene firma de código, Windows puede mostrar "Windows protegió su PC": haz clic en **Más información** y luego en **Ejecutar de todas formas**. Pide permisos de administrador, se instala en `C:\Program Files\Mattofessor` y crea un acceso directo en el escritorio.
3. Abre League of Legends e inicia sesión; Mattofessor se conecta solo. Se inicia con Windows (puedes desactivarlo en Ajustes).
4. Opcional: consigue tu propia clave gratuita de la API de Riot para ver las victorias y derrotas exactas en clasificatorias: Ajustes > Clave de la API de Riot (opcional) > **Guía paso a paso con imágenes**. Cada persona usa su propia clave; no compartas la tuya.

Necesita Windows 10 u 11 (WebView2 se instala solo si falta). Para que el panel aparezca sobre el juego, League debe estar en modo **Sin bordes** o **En ventana**. Atajos: `Ctrl+Shift+M` panel, `Ctrl+Shift+N` temporizadores de hechizos enemigos (se pueden cambiar en Ajustes). Para desinstalarlo, ve a Configuración de Windows > Aplicaciones. Marca **Delete the application data** para borrar todo lo que guardó la aplicación; si no, se queda en `%APPDATA%\Mattofessor`.

### Si el antivirus lo bloquea

**"Windows protegió su PC"** aparece porque el instalador no tiene firma de código. No significa que se haya encontrado un virus. Comprueba que lo descargaste desde la página Releases de este repositorio y haz clic en **Más información** > **Ejecutar de todas formas**.

**Si el antivirus muestra el nombre de una amenaza (por ejemplo, un troyano o un programa de robo de datos) o pone un archivo en cuarentena**, no lo ejecutes ni lo restaures, y no añadas ninguna exclusión. Puede ser un falso positivo: la aplicación no tiene firma de código y lee el archivo local de inicio de sesión del cliente de League (lockfile) y la pantalla. Pero deja que lo comprobemos primero. [Abre un issue](https://github.com/mattcui951/mattofessor/issues) con la versión de la aplicación, el nombre del archivo, el nombre del antivirus, el nombre de la detección y, si aún puedes leer el archivo, su SHA-256 (`Get-FileHash <archivo>` en PowerShell). Puedes comparar ese valor con el que aparece en la página Releases. Si coinciden, tienes el archivo que publicamos, pero eso no demuestra que sea seguro.

### macOS

1. Descarga `Mattofessor_x.y.z_universal.dmg` de la última versión (Apple Silicon e Intel), ábrelo y arrastra Mattofessor a Aplicaciones.
2. Para ver las victorias en las cartas de aumento, permite Mattofessor en **Ajustes del Sistema > Privacidad y seguridad > Grabación de pantalla y audio del sistema** (Ajustes > Lector de aumentos tiene un botón) y reinicia Mattofessor.

Necesita macOS 13 o posterior (las victorias en las cartas, macOS 14). Mattofessor vive en la barra de menús; los ajustes están en `~/Library/Application Support/Mattofessor` y la clave de Riot en tu llavero. Para desinstalarlo, primero desactiva **Abrir al iniciar sesión** y quita la clave de Riot en Ajustes; después mueve la aplicación a la Papelera y borra `~/Library/Application Support/Mattofessor`, `~/Library/WebKit/com.matt.mattofessor` y `~/Library/Caches/com.matt.mattofessor`.

## Actualizaciones

Mattofessor busca la última versión de este repositorio en segundo plano (sin cuenta de GitHub): cada 30 minutos y al abrir la ventana o volver a ella. Cuando hay una versión nueva aparece un aviso: haz clic en **Actualizar ahora**, acepta el aviso de Windows y se reinicia con la nueva versión. Nunca se actualiza durante una partida. En Ajustes > Actualizaciones puedes desactivar la búsqueda automática o pulsar **Buscar actualizaciones**.

## Idiomas

En Ajustes > Idioma eliges uno o dejas que siga al cliente de League. Cada idioma muestra solo su propio texto: los nombres y descripciones de campeones, objetos y aumentos, las reglas y las notas del parche vienen de los datos oficiales de Riot en ese idioma. Lo que aún no está traducido se oculta y se cuenta, sin mezclar otro idioma.

## Opcional: clave de la API de Riot

El cliente de League oculta las derrotas en clasificatorias de los demás jugadores. Con una clave de la API de Riot verás las victorias, derrotas y porcentajes exactos de todos, y la detección de cuentas secundarias será más precisa. Entra en [developer.riotgames.com](https://developer.riotgames.com/) con tu cuenta de Riot y elige Register Product > Personal API Key: es solo para uso personal, se aprueba al momento y no caduca. La Development API Key del panel caduca a las 24 horas, por eso la guía de la aplicación no la usa. La clave se guarda cifrada con DPAPI de Windows en tu PC y nunca se muestra en pantalla.

## De dónde salen los datos

- La API local del cliente de League con tu sesión iniciada (LCU) y la Live Client Data API del juego. Los nombres e iconos vienen de Data Dragon, el CDN público de Riot. No hay ningún servidor propio.
- Clasificaciones y builds de la Grieta del Invocador: el servicio público de OP.GG ([opgginc/opgg-mcp](https://github.com/opgginc/opgg-mcp)).
- Porcentajes de victorias de ARAM: Caos: 海克斯大乱斗统计数据 ([czgreat/aramhex-data](https://github.com/czgreat/aramhex-data)), con licencia [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), a partir de millones de partidas en los servidores de China. Mattofessor cita la fuente allí donde aparecen estas cifras y es gratis para siempre (sin fines comerciales).
- Ajustes de campeones en ARAM: Caos: la [League of Legends Wiki](https://wiki.leagueoflegends.com/en-us/ARAM:_Mayhem) (CC BY-SA 3.0). Nombres y descripciones de aumentos: datos del juego de Riot (vía [CommunityDragon](https://communitydragon.org)).
- Notas del parche: las notas oficiales de Riot en cada idioma.
- Composiciones de Teamfight Tactics: las estadísticas públicas de TFT de Tencent para los servidores de China, consultadas cuatro veces al día.
  Tencent solo cuenta los tableros que asocia a una composición (unos dos de cada cinco), así que la
  aplicación muestra el tamaño de cada muestra y lo recientes que son las cifras.
- Tablas de Teamfight Tactics (probabilidades de la tienda, reserva, XP, oro, aumentos): las notas del parche de Riot y referencias conocidas de la comunidad, mantenidas a mano para cada set; cada tabla indica sus fuentes y cuándo se comprobó.

## Licencia

Mattofessor se puede usar gratis, pero no se permite reutilizar su código. La [licencia](LICENSE) cubre todas las versiones posteriores a la 1.0.46; la versión 1.0.46 y las anteriores conservan la licencia MIT. Los datos que muestra conservan su propia licencia: los de AramHex, CC BY-NC 4.0; los de la League of Legends Wiki, CC BY-SA 3.0; los datos del juego y las notas del parche pertenecen a Riot.

## Aviso legal

Mattofessor no está respaldado por Riot Games y no refleja las opiniones de Riot Games ni de nadie que participe oficialmente en la producción o gestión de las propiedades de Riot Games. Riot Games y todas sus propiedades asociadas son marcas comerciales o marcas comerciales registradas de Riot Games, Inc.
