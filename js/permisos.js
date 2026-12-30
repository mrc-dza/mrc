// Selector de acceso a capítulos por usuario.
// Formato guardado en la base (usuarios_acceso.permisos):
//   { "progoo": "*", "sis101": [1, 3] }   -> "*" = toda la materia, lista = solo esos capítulos
//   null o {}                             -> sin acceso (los admin siempre tienen acceso total)
const Permisos = (() => {
  const { el } = UI;
  let catalogo = {};
  let cargado = false;
  let promesaCarga = null;

  function invalidarCatalogo() {
    cargado = false;
  }

  async function cargarCatalogo(forzar = false) {
    if (cargado && !forzar) return catalogo;
    if (promesaCarga) return promesaCarga;

    promesaCarga = (async () => {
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
      cargado = true;
      return m;
    })();

    try {
      return await promesaCarga;
    } finally {
      promesaCarga = null;
    }
  }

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

  function crearSelector(contenedor) {
    let sel = {};
    let bloqueado = false;
    const abiertas = new Set();

    const nombresMaterias = () =>
      [...new Set([...Object.keys(catalogo), ...Object.keys(sel)])].sort((a, b) => a.localeCompare(b));

    const capsDe = (mat) => {
      const base = catalogo[mat] || [];
      const sueltos = sel[mat] ? [...sel[mat].caps].filter((c) => !base.includes(c)) : [];
      return [...base, ...sueltos].sort((a, b) => a - b);
    };

    const asegurar = (mat) => (sel[mat] ||= { todo: false, caps: new Set() });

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
      return mats
        ? `${mats} mat., ${caps} cap.`
        : 'Sin acceso';
    }

    function pintar() {
      if (bloqueado) {
        contenedor.replaceChildren(el('p', { class: 'suave' }, 'Los administradores tienen acceso a todas las materias y capítulos.'));
        return;
      }

      const materias = nombresMaterias();
      const barra = el('div', { class: 'perm-barra' },
        el('span', { class: 'perm-cuenta' }, contar()),
        el('span', { class: 'espacio' }),
        el('button', { class: 'btn sec mini', type: 'button', onclick: () => {
          for (const m of materias) asegurar(m).todo = true;
          pintar();
        } }, 'Todo'),
        el('button', { class: 'btn sec mini', type: 'button', onclick: () => {
          sel = {};
          pintar();
        } }, 'Ninguno'),
      );

      if (!materias.length) {
        contenedor.replaceChildren(
          barra,
          el('p', { class: 'suave' }, cargado ? 'Aún no hay capítulos en la base.' : 'Cargando capítulos…'),
        );
        return;
      }

      const lista = el('div', { class: 'perm-lista' }, ...materias.map((mat) => {
        const s = sel[mat] || { todo: false, caps: new Set() };
        const caps = capsDe(mat);
        const huerfana = cargado && !catalogo[mat];
        const nMarcados = s.todo ? caps.length : s.caps.size;

        const etiqueta = el('label', { class: 'perm-cab', onclick: (e) => e.stopPropagation() },
          el('input', {
            type: 'checkbox',
            checked: s.todo,
            onchange: (e) => {
              const x = asegurar(mat);
              if (e.target.checked) x.todo = true;
              else {
                x.todo = false;
                x.caps = new Set(catalogo[mat] || []);
              }
              pintar();
            },
          }),
          el('strong', {}, mat),
          huerfana ? el('span', { class: 'insignia aviso', title: 'Esta materia ya no existe en la base' }, 'no existe') : null,
        );

        const chips = el('div', { class: 'perm-caps' }, ...caps.map((c) => {
          const existe = !cargado || (catalogo[mat] || []).includes(c);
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
      poner(permisos) {
        sel = {};
        abiertas.clear();
        if (permisos && typeof permisos === 'object') {
          for (const [mat, regla] of Object.entries(permisos)) {
            if (regla === '*') asegurar(mat).todo = true;
            else if (Array.isArray(regla) && regla.length) asegurar(mat).caps = new Set(regla.map(Number));
          }
        }
        pintar();
      },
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
      alCambiarRol(rol) {
        bloqueado = rol === 'admin';
        pintar();
      },
      repintar: pintar,
      limpiar() {
        sel = {};
        abiertas.clear();
        pintar();
      },
    };
  }

  return { cargarCatalogo, invalidarCatalogo, crearSelector, resumen };
})();
