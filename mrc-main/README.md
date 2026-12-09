# Panel de administración

Panel para gestionar **capítulos JSON** y **usuarios** a través de la Edge Function `inyector`.
Sin dependencias ni paso de compilación: HTML, CSS y JavaScript puros.

## Estructura

```
panel-admin/
├── index.html
├── css/styles.css
└── js/
    ├── config.js     URL de la Edge Function
    ├── api.js        Cliente de la API (credenciales solo en memoria)
    ├── ui.js         Utilidades: DOM seguro, avisos, confirmación, paginador
    ├── capitulos.js  Subir, listar, fusionar, descargar, eliminar
    ├── permisos.js   Selector de acceso a materias y capítulos por usuario
    ├── usuarios.js   Crear, listar, editar, desbloquear, eliminar
    ├── extractor.js  Extrae calculadoras y diagramas de .html, fusiona variantes y sube a la base
    └── main.js       Inicio de sesión y navegación
```

## Uso

1. Revisa la URL en `js/config.js`.
2. Despliega primero el backend nuevo (`migracion.sql` y luego `index.ts`).
3. Abre `index.html` en el navegador o súbelo a cualquier hosting estático.
   Si restringes CORS con `ALLOWED_ORIGINS`, incluye el origen donde lo alojes.
4. Entra con una cuenta de rol admin.

## Notas

- La contraseña no se guarda en el navegador: al recargar la página hay que volver a entrar.
- Las contraseñas de los usuarios no se pueden ver (están cifradas). Al crear un usuario se
  muestran una sola vez para que puedas copiarlas.
- Al editar un usuario, deja la contraseña vacía para no cambiarla.
- **Acceso a capítulos:** al crear o editar un usuario (rol `usuario`) marcas qué materias y capítulos
  puede abrir. "Toda la materia" guarda `"*"` y cubre también los capítulos que subas después; si
  marcas capítulos sueltos solo tendrá esos. Sin nada marcado el usuario no puede abrir ninguno
  (el backend niega por defecto). Los admin siempre tienen acceso total. La tabla de usuarios muestra
  el resumen en la columna "Acceso a capítulos".
- Si te editas a ti mismo (cambiar tu usuario o contraseña), la sesión del panel se actualiza sola.
- Al subir un capítulo que ya existe (misma materia y número), se reemplaza su contenido.
- Para modificar un capítulo usa **Fusionar**: lo abre en el Extractor con lo guardado en la base.

## Extractor

Convierte páginas `.html` con `div.ejercicio` y `.calculadora` (calculadoras y diagramas GoJS) en el
JSON de un capítulo, con las variantes agrupadas por ejercicio.

1. Arrastra uno o varios `.html` y, si quieres, `.json` previos. La materia y el capítulo se detectan
   por la ruta del script, el título de la página o el nombre del archivo (o escríbelos a mano).
2. Si ya existe una variante con contenido distinto, **no se pisa**: aparece en "Variantes distintas"
   y decides si sobrescribirla.
3. **Traer de la base** carga el capítulo guardado para fusionarlo con lo que cargaste. También
   puedes usar **Fusionar** desde la lista de Capítulos.
4. **Subir a la base** reemplaza el capítulo completo. Antes compara con lo guardado y te avisa si
   se perderían variantes que no tienes cargadas.
5. Puedes cargar **varias materias y capítulos a la vez**: cada uno queda como un elemento separado de
   la lista. Con **Ver JSON** eliges cuál editar (los campos Materia y Capítulo afectan solo al elegido),
   y **Subir todos** los sube en una sola acción. Un `.json` también puede traer una lista de capítulos.
6. **Limpiar** vacía todo: capítulos cargados, materia, capítulo, nombre y avisos.
7. También puedes descargar el JSON (**Descargar actual** o **Descargar todos**).

## Interfaz compacta

- Las secciones secundarias (subida de JSON, ayuda del Extractor, IDs, variantes, vista previa) son
  **pestañitas plegables**: pulsa el título para desplegar o plegar.
- En **Usuarios**, el botón **+** abre un formulario emergente para crear un usuario; al crearlo se muestran
  los datos una sola vez sobre la tabla.
- En el selector de acceso, cada materia se pliega y muestra `marcados/total`; desplégala para elegir capítulos.
- Las barras de scroll son delgadas (6 px).
