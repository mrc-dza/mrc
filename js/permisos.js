// Selector de acceso a capítulos por usuario.
// Formato guardado en la base (columna usuarios_acceso.permisos):
//   { "progoo": "*", "sis101": [1, 3] }   → "*" = toda la materia, lista = solo esos capítulos
//   null o {}                             → sin acceso (los admin siempre tienen acceso total)
const Permisos = (() => {
  const { el } = UI;
  let catalogo = {}; // materia -> [capítulos existentes en la base]

  /** Lee todas las materias/capítulos que existen en la base. */
  async function cargarCatalogo() {
    const m = {};
    let pagina = 1;
    for (;;) {
      const r = await Api.listar('capitulos_json', { pagina, por_pagina: 500, orden: 'materia' });
      for (const f of r.filas) (m[f.materia] ||= []).push(Number(f.capitulo));
      if (!r.filas.length || pagina * r.por_pagina >= r.total) break;
      pagina++;
    }
    for (const k of Object.keys(m)) m[k].sort((a, b) => a - b);
    catalogo = m;
    return m;
  }

  /** Texto corto para la tabla: "Total", "Sin acceso", "progoo (todos) · sis101: 1, 3". */
  function resumen(rol, permisos) {
    if (rol === 'admin') return 'Acceso total';
    if (!permisos || typeof permisos !== 'object') return 'Sin acceso';
    const partes = [];
    for (const [mat, regla] of Object.entries(permisos)) {
      if (regla === '*') partes.push(`${mat} (todos)`);
      else if (Array.isArray(regla) && regla.length) {
        partes.push(`${mat}: ${[...regla].sort((a, b) => a - b).join(', ')}`);
      }
    }
    return partes.length ? partes.join(' · ') : 'Sin acceso';
  }

  /** Crea un selector dentro de `contenedor`. */
  function crearSelector(contenedor) {
    // materia -> { todo: bool, caps: Set<number> }
    let sel = {};
    let bloqueado = false; // true cuando el rol es admin
    const abiertas = new Set(); // materias desplegadas

    const nombresMaterias = () =>
      [...new Set([...Object.keys(catalogo), ...Object.keys(sel)])].sort((a, b) => a.localeCompare(b));

    const capsDe = (mat) => {
      const base = catalogo[mat] || [];
      const sueltos = sel[mat] ? [...sel[mat].caps].filter((c) => !base.includes(c)) : [];
      return [...base, ...sueltos].sort((a, b) => a - b);
    };

    function asegurar(mat) {
      return (sel[mat] ||= { todo: false, caps: new Set() });
    }

    function contar() {
      let mats = 0;
      let caps = 0;
      for (const [mat, s] of Object.entries(sel)) {
        if (s.todo) {
          mats++;
          caps += (catalogo[mat] || []).length;
        } else if (s.caps.size) {
          mats++;
          caps += s.caps.size;
        }
      }
      return mats ? `${mats} materia${mats === 1 ? '' : 's'}, ${caps} capítulo${caps === 1 ? '' : 's'} con acceso` : 'Sin acceso a ningún capítulo';
    }

    function pintar() {
      if (bloqueado) {
        contenedor.replaceChildren(el('p', { class: 'suave perm-nota' }, 'Los administradores tienen acceso a todas las materias y capítulos.'));
        return;
      }
      const materias = nombresMaterias();
      const cuenta = el('span', { class: 'perm-cuenta' }, contar());

      const barra = el('div', { class: 'perm-barra' },
        cuenta,
        el('span', { class: 'espacio' }),
        el('button', { class: 'btn sec mini', type: 'button', onclick: () => {
          for (const m of materias) asegurar(m).todo = true;
          pintar();
        } }, 'Dar acceso a todo'),
        el('button', { class: 'btn sec mini', type: 'button', onclick: () => {
          sel = {};
          pintar();
        } }, 'Quitar todo'),
      );

      if (!materias.length) {
        contenedor.replaceChildren(
          barra,
          el('p', { class: 'suave perm-nota' }, 'Aún no hay capítulos en la base. Sube alguno en la sección Capítulos o Extractor.'),
        );
        return;
      }

      const lista = el('div', { class: 'perm-lista' }, ...materias.map((mat) => {
        const s = sel[mat] || { todo: false, caps: new Set() };
        const caps = capsDe(mat);
        const huerfana = !catalogo[mat];

        const nMarcados = s.todo ? caps.length : s.caps.size;
            const etiqueta = el('label', { class: 'perm-cab', onclick: (e) => e.stopPropagation() },
          el('input', {
            type: 'checkbox',
            checked: s.todo,
            onchange: (e) => {
              const x = asegurar(mat);
              if (e.target.checked) x.todo = true;
              else {
                // Al quitar "toda la materia" quedan marcados los capítulos actuales para ir desmarcando
                x.todo = false;
                x.caps = new Set(catalogo[mat] || []);
              }
              pintar();
            },
          }),
          el('strong', {}, mat),
          el('span', { class: 'suave' }, ' toda la materia'),
          huerfana ? el('span', { class: 'insignia aviso', title: 'Esta materia ya no existe en la base' }, 'no existe') : null,
        );

        const chips = el('div', { class: 'perm-caps' }, ...caps.map((c) => {
          const existe = (catalogo[mat] || []).includes(c);
          const marcado = s.todo || s.caps.has(c);
          return el('label', {
            class: `perm-cap${marcado ? ' on' : ''}${existe ? '' : ' huerfano'}`,
            title: existe ? '' : 'Este capítulo ya no existe en la base',
          },
            el('input', {
              type: 'checkbox',
              checked: marcado,
              disabled: s.todo,
              onchange: (e) => {
                const x = asegurar(mat);
                if (e.target.checked) x.caps.add(c);
                else x.caps.delete(c);
                pintar();
              },
            }),
            `Cap. ${c}`,
          );
        }));

        return el('details', {
          class: 'perm-mat',
          open: abiertas.has(mat),
          ontoggle: (e) => {
            if (e.target.open) abiertas.add(mat);
            else abiertas.delete(mat);
          },
        },
          el('summary', {}, etiqueta, el('span', { class: 'perm-num' }, `${nMarcados}/${caps.length}`)),
          chips,
        );
      }));

      contenedor.replaceChildren(barra, lista);
    }

    return {
      /** Carga los permisos guardados de un usuario (o null para empezar vacío). */
      poner(permisos) {
        sel = {};
        if (permisos && typeof permisos === 'object') {
          for (const [mat, regla] of Object.entries(permisos)) {
            if (regla === '*') asegurar(mat).todo = true;
            else if (Array.isArray(regla) && regla.length) asegurar(mat).caps = new Set(regla.map(Number));
          }
        }
        pintar();
      },
      /** Objeto listo para enviar a la API. Vacío = sin acceso. */
      valor() {
        const out = {};
        for (const [mat, s] of Object.entries(sel)) {
          if (s.todo) out[mat] = '*';
          else if (s.caps.size) out[mat] = [...s.caps].sort((a, b) => a - b);
        }
        return out;
      },
      vacio() {
        return Object.keys(this.valor()).length === 0;
      },
      /** Muestra u oculta el selector según el rol. */
      alCambiarRol(rol) {
        bloqueado = rol === 'admin';
        pintar();
      },
      repintar: pintar,
      limpiar() {
        sel = {};
        pintar();
      },
    };
  }

  return { cargarCatalogo, crearSelector, resumen };
})();
