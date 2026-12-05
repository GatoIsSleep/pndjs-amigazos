// Reacciones del modo "Juegos del Hambre": situaciones que provoca un rasgo (o un estado) de un tributo.
// Cuanto más fuerte es el rasgo en la partida (×0,5 … ×2), más a menudo aparece y mejor le sale.
//   rasgo / estado: qué la dispara (en quien la protagoniza, {1})
//   n: participantes (1, 2 o 3) · fases: dónde puede pasar (por defecto día, noche y banquete)
//   cond(a, H): condición para {1} · objetivo(b, a, H): peso para elegir a {2} (0 = no vale)
//   run(a, b, H, m, c): devuelve el evento. m = intensidad del rasgo (o nivel del estado)
// H.atacar(atacante, víctima, o) · H.peligro(tributo, o) · H.duelo(a, b, o) · H.hacer(texto, [ps], fn)
const REACCIONES = GUARDIA.sellar([
  // ===================== Rasgos buenos =====================
  { rasgo: 'sangre_fria', peso: 1.4,
    objetivo: (b, a, H) => (b.hambre >= 40 || b.salud <= 60) && !H.aliados(a, b) ? 1 + b.hambre / 40 : 0,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{2} se acerca a {1} a pedirle algo de comida. {1} le ofrece un trozo de pan con una sonrisa…',
      ok: '…y, a sangre fría, le apuñala mientras come.',
      ko: '…e intenta apuñalarle a sangre fría, pero {2} reacciona a tiempo y huye herido.',
      bonus: 1.5 * m, koFx: (T) => H.est(b, 'desconfianza', 1) }) },
  { rasgo: 'sangre_fria', peso: .8, fases: ['sangre', 'banquete', 'dia'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{2} se lanza contra {1} con una lanza. {1} ni parpadea: le desarma de un golpe…',
      ok: '…y se la devuelve sin piedad.', ko: '…y le deja escapar con un corte en el brazo.',
      bonus: 1.2 * m, okFx: () => H.give(a, 'arma'), koFx: () => H.give(a, 'arma') }) },

  { rasgo: 'fuerza', peso: 1,
    objetivo: (b, a, H) => !H.aliados(a, b) && H.cosas(b).length && H.eff(b).fuerza < H.eff(a).fuerza ? 1 : 0,
    run: (a, b, H) => {
      const k = H.pick(H.cosas(b));
      return H.hacer(`{1} le arrebata a {2} su ${H.nombre(k)} de un solo tirón y le tira al barro.`, [a, b], () => {
        H.mover(b, a, k); H.stat(b, 'salud', -8); H.odia(b, a);
      });
    } },
  { rasgo: 'fuerza', peso: .9,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : Math.max(.1, H.eff(a).fuerza - H.eff(b).fuerza),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} se cruza con {2} en un claro y no se lo piensa…',
      ok: '…le derriba con sus propias manos.', ko: '…le lanza contra un árbol, pero {2} consigue escapar a rastras.',
      bonus: 1.2 * m }) },

  { rasgo: 'velocidad', peso: 1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H) => H.hacer('{2} intenta atrapar a {1}, pero {1} es tan rápido que le deja atrás… y de paso le roba la cantimplora.', [a, b], () => {
      H.stat(a, 'hambre', -12); H.est(b, 'agotamiento', 1); H.odia(b, a); H.est(a, 'adrenalina', 1);
    }) },
  { rasgo: 'velocidad', n: 1, peso: .7,
    run: (a, b, H) => H.hacer('{1} recorre media arena en una tarde y encuentra un campamento abandonado.', [a], () => {
      H.give(a, 'comida'); H.stat(a, 'ingenio', 1);
    }) },

  { rasgo: 'punteria', n: 1, peso: 1, cond: (a) => a.hambre >= 25,
    run: (a, b, H) => H.hacer('{1} abate un ciervo a cincuenta metros con un solo tiro.', [a], () => {
      H.stat(a, 'hambre', -35); H.give(a, 'comida'); H.est(a, 'cazador', 1);
    }) },
  { rasgo: 'punteria', peso: 1.1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1 + H.lvl(b, 'malafama') + H.lvl(b, 'cojera') + H.tm(b, 'bocazas'),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} ve a {2} a lo lejos, contiene la respiración y apunta…',
      ok: '…tiro certero. {2} no se vuelve a levantar.', ko: '…el proyectil le roza la cabeza y {2} escapa aturdido.',
      bonus: 1.3 * m + (H.item(a, 'arco') ? 1 : 0), tags: ['distancia'], tipo: 'distancia' }) },

  { rasgo: 'resistencia', n: 1, peso: 1.2, cond: (a, H) => a.salud <= 65 || H.lvl(a, 'herida'),
    run: (a, b, H) => H.hacer('{1} se cose la herida con hilo de pescar y sigue como si nada.', [a], () => {
      H.stat(a, 'salud', 22); H.est(a, 'herida', -3); H.stat(a, 'cordura', 1);
    }) },
  { rasgo: 'resistencia', n: 1, peso: .7, cond: (a, H) => H.lvl(a, 'hipotermia') || H.lvl(a, 'cojera'),
    run: (a, b, H) => H.hacer('{1} aprieta los dientes y aguanta el dolor sin quejarse.', [a], () => {
      H.est(a, 'hipotermia', -2); H.est(a, 'cojera', -1); H.stat(a, 'salud', 8);
    }) },

  { rasgo: 'sigilo', peso: 1.1, fases: ['dia', 'noche'],
    objetivo: (b, a, H) => !H.aliados(a, b) && H.cosas(b).length ? 1 + H.cosas(b).length : 0,
    run: (a, b, H) => H.hacer('{1} se cuela en el campamento de {2} y le vacía la mochila sin hacer ruido.', [a, b], () => {
      for (const k of H.cosas(b)) H.mover(b, a, k);
      H.est(b, 'paranoia', 1);
    }) },
  { rasgo: 'sigilo', peso: 1, fases: ['noche'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : .3 + H.tm(b, 'ronquidos') + H.tm(b, 'sueno_profundo') + H.lvl(b, 'agotamiento'),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} se desliza entre las sombras hasta donde duerme {2}…',
      ok: '…{2} ya no despierta.', ko: '…pero una rama cruje, {2} se despierta y huye.',
      bonus: 1.8 * m, tags: ['sueno'] }) },

  { rasgo: 'agilidad', n: 1, peso: .8,
    run: (a, b, H) => H.hacer('{1} trepa al árbol más alto de la arena y descubre un nido lleno de huevos.', [a], () => {
      H.stat(a, 'hambre', -25); H.stat(a, 'cordura', 1);
    }) },
  { rasgo: 'agilidad', peso: 1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H) => H.hacer('{2} embosca a {1}, pero {1} da una voltereta, esquiva el golpe y desaparece entre los árboles.', [a, b], () => {
      H.est(a, 'adrenalina', 1); H.est(b, 'agotamiento', 1); H.odia(a, b);
    }) },

  { rasgo: 'vision_nocturna', peso: 1.4, fases: ['noche'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: 'En plena oscuridad, {1} ve perfectamente a {2}, que no ve nada…',
      ok: '…y le elimina sin que sepa de dónde le vino.', ko: '…pero tropieza en el último momento y {2} huye herido.',
      bonus: 2 * m }) },

  { rasgo: 'pulmones', peso: 1.2,
    objetivo: (b) => 1 + 3 * (b.est.hipotermia || 0) + 3 * (b.rasgos.some((t) => t.id === 'miedo_agua') ? 1 : 0),
    run: (a, b, H) => H.hacer('{2} cae al río y no sabe nadar. {1} se lanza al agua y le saca a la orilla.', [a, b], (T) => {
      H.ally(T, [a, b]); H.stat(b, 'salud', -5); H.est(b, 'hipotermia', 1); H.stat(b, 'cordura', 1);
    }) },
  { rasgo: 'pulmones', n: 1, peso: .8,
    run: (a, b, H) => H.hacer('{1} aguanta la respiración bajo el agua dos minutos y pesca con las manos.', [a], () => {
      H.stat(a, 'hambre', -30); H.est(a, 'cazador', 1);
    }) },

  { rasgo: 'estrategia', peso: 1.2,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1 + (H.odiaA(a, b) ? 3 : 0),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} pasa el día preparando una trampa en el camino de {2}…',
      ok: '…y funciona a la perfección.', ko: '…{2} cae en ella, pero consigue liberarse con el tobillo destrozado.',
      bonus: 1.5 * m + H.lvl(a, 'trampero'), tags: ['trampa'], tipo: 'trampa',
      okFx: () => H.est(a, 'trampero', 1), koFx: () => { H.est(a, 'trampero', 1); H.est(b, 'cojera', 1); } }) },
  { rasgo: 'estrategia', n: 1, peso: .7,
    run: (a, b, H) => H.hacer('{1} estudia los movimientos de los Vigilantes y se anticipa al próximo desastre.', [a], () => {
      H.est(a, 'superviviente', 1); H.stat(a, 'ingenio', 1);
    }) },

  { rasgo: 'carisma', peso: 1.1,
    objetivo: (b, a, H) => H.item(b, 'comida') ? 1 : 0,
    run: (a, b, H) => H.hacer('{1} convence a {2} de que le dé la mitad de su comida. Y encima {2} le da las gracias.', [a, b], () => {
      H.quitar(b, 'comida'); H.stat(a, 'hambre', -25); H.stat(a, 'cordura', 1);
    }) },
  { rasgo: 'carisma', peso: 1,
    objetivo: (b, a, H) => !H.aliados(a, b) && H.lvl(b, 'desconfianza') < 2 ? 1 : 0,
    run: (a, b, H) => H.hacer('{1} se pone a hablar con {2} y en cinco minutos ya son mejores amigos.', [a, b], (T) => {
      H.ally(T, [a, b]); H.stat(a, 'cordura', 1); H.stat(b, 'cordura', 1);
    }) },

  { rasgo: 'instinto', n: 1, peso: .9,
    run: (a, b, H) => H.hacer('{1} presiente algo raro y cambia de refugio. Esa misma noche, el antiguo se derrumba.', [a], () => {
      H.est(a, 'superviviente', 1); H.est(a, 'bendicion', 1);
    }) },
  { rasgo: 'instinto', n: 1, peso: 1, cond: (a) => a.hambre >= 35,
    run: (a, b, H) => H.hacer('{1} sigue a una bandada de pájaros y encuentra agua y árboles frutales.', [a], () => {
      H.stat(a, 'hambre', -32); H.give(a, 'comida');
    }) },

  { rasgo: 'lealtad', peso: 1.4,
    objetivo: (b, a, H) => H.aliados(a, b) && (b.hambre >= 45 || b.salud <= 55) ? 2 : 0,
    run: (a, b, H) => H.hacer('{1} ve a {2} en apuros y le da su última ración sin dudarlo.', [a, b], () => {
      H.stat(b, 'hambre', -35); H.stat(b, 'salud', 10); H.stat(a, 'hambre', 10); H.stat(a, 'cordura', 1); H.stat(b, 'cordura', 1);
    }) },
  { rasgo: 'lealtad', peso: 1, fases: ['noche'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 : 0,
    run: (a, b, H) => H.hacer('{1} hace guardia toda la noche para que {2} pueda dormir tranquilo.', [a, b], () => {
      H.est(b, 'agotamiento', -2); H.stat(b, 'salud', 10); H.est(a, 'agotamiento', 1);
    }) },

  { rasgo: 'ingenio', n: 1, peso: 1,
    run: (a, b, H) => {
      const arco = !H.item(a, 'arco');
      return H.hacer(arco ? '{1} fabrica un arco con una rama flexible y los cordones de sus zapatillas.' : '{1} fabrica una lanza con punta de piedra.', [a], () => {
        H.give(a, arco ? 'arco' : 'arma'); H.stat(a, 'ingenio', 1);
      });
    } },
  { rasgo: 'ingenio', n: 1, peso: .7,
    run: (a, b, H) => H.hacer('{1} monta un sistema con hojas grandes para recoger agua de lluvia.', [a], () => {
      H.stat(a, 'hambre', -20); H.stat(a, 'cordura', 1);
    }) },

  { rasgo: 'intuicion', peso: 1.5,
    objetivo: (b, a, H) => H.aliados(a, b) ? 2 * H.tm(b, 'traicion') + H.lvl(b, 'traidor') : 0,
    run: (a, b, H) => H.hacer('{1} nota algo raro en {2}… y descubre que planeaba traicionarle. Se marcha antes de que sea tarde.', [a, b], () => {
      H.romper(a, b); H.est(a, 'paranoia', 1); H.est(b, 'malafama', 1); H.odia(a, b);
    }) },
  { rasgo: 'intuicion', n: 1, peso: .8,
    run: (a, b, H) => H.hacer('{1} se detiene en seco: hay una trampa escondida que nadie más habría visto.', [a], () => {
      H.est(a, 'superviviente', 1); H.stat(a, 'ingenio', 1);
    }) },

  { rasgo: 'plantas', peso: 1.3,
    objetivo: (b, a, H) => !H.odiaA(a, b) && (H.lvl(b, 'herida') || H.lvl(b, 'intoxicacion') || b.salud <= 60) ? 2 : 0,
    run: (a, b, H) => H.hacer('{1} cura a {2} con un emplasto de hierbas que solo conoce {1}.', [a, b], (T) => {
      H.stat(b, 'salud', 25); H.est(b, 'herida', -3); H.est(b, 'intoxicacion', -2); H.ally(T, [a, b]);
    }) },
  { rasgo: 'plantas', peso: .9,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1 + (H.odiaA(a, b) ? 3 : 0),
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} mezcla bayas venenosas en el agua de {2}…',
      ok: '…{2} bebe sin sospechar nada.', ko: '…{2} nota un sabor raro y la escupe, aunque pasa el día vomitando.',
      chance: .3 + .15 * m - .1 * H.tm(b, 'intuicion') - .1 * H.tm(b, 'plantas'), tipo: 'veneno',
      sinHerida: true, koFx: () => H.est(b, 'intoxicacion', 2) }) },

  { rasgo: 'patrocinadores', n: 1, peso: 1.3,
    run: (a, b, H) => H.hacer('¡El público adora a {1}! Le llueven paracaídas: comida, medicinas y una nota que dice «eres el mejor».', [a], () => {
      H.give(a, 'comida'); H.give(a, 'botiquin'); H.est(a, 'favorito', 1); H.stat(a, 'cordura', 1);
    }) },
  { rasgo: 'patrocinadores', peso: .8,
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 : 0,
    run: (a, b, H) => H.hacer('{1} recibe un paquete de patrocinador y lo comparte con {2}.', [a, b], () => {
      H.stat(a, 'hambre', -20); H.stat(b, 'hambre', -20); H.est(a, 'favorito', 1);
    }) },

  { rasgo: 'calma', peso: 1.3,
    objetivo: (b, a, H) => H.lvl(b, 'paranoia') + H.lvl(b, 'locura') * 2 + H.tm(b, 'panico'),
    run: (a, b, H) => H.hacer('{2} entra en pánico, pero {1} le calma con su voz tranquila.', [a, b], (T) => {
      H.stat(b, 'cordura', 2); H.est(b, 'locura', -1); H.est(b, 'paranoia', -2); H.ally(T, [a, b]);
    }) },

  { rasgo: 'suerte', n: 1, peso: 1,
    run: (a, b, H) => H.hacer('{1} tropieza con una caja enterrada: dentro hay un arma y comida para días.', [a], () => {
      H.give(a, 'arma'); H.give(a, 'comida');
    }) },
  { rasgo: 'suerte', n: 1, peso: .8,
    run: (a, b, H) => H.hacer('Una flecha perdida pasa a un centímetro de la cabeza de {1}. Ni se entera.', [a], () => {
      H.est(a, 'bendicion', 1);
    }) },

  { rasgo: 'liderazgo', n: 3, peso: 1.2,
    objetivo: (b, a, H) => !H.aliados(a, b) && H.lvl(b, 'desconfianza') < 2 ? 1 : 0,
    run: (a, b, H, m, c) => H.hacer('{1} reúne a {2} y {3} y organiza un plan para sobrevivir juntos.', [a, b, c], (T) => {
      H.ally(T, [a, b, c]); for (const q of [a, b, c]) H.stat(q, 'cordura', 1);
    }) },
  { rasgo: 'liderazgo', peso: .8,
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 + Math.max(0, 5 - H.eff(b).cordura) : 0,
    run: (a, b, H) => H.hacer('{1} anima a {2}, que estaba a punto de rendirse.', [a, b], () => {
      H.stat(b, 'cordura', 2); H.est(b, 'locura', -1);
    }) },

  // ===================== Rasgos malos =====================
  { rasgo: 'ronquidos', peso: 1.4, fases: ['noche'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H, m) => H.atacar(b, a, {
      txt: 'Los ronquidos de {1} se oyen a cien metros. {2} los sigue…',
      ok: '…y le encuentra dormido.', ko: '…pero {1} se despierta de un ronquido justo a tiempo y escapa herido.',
      bonus: 1.5 * m, tags: ['sueno'], ps: [a, b] }) },
  { rasgo: 'bocazas', peso: 1.3,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H, m) => H.atacar(b, a, {
      txt: '{1} se pone a gritar «¡por aquí no hay nadie!» y {2} le oye…',
      ok: '…{2} le hace callar para siempre.', ko: '…{2} le ataca, pero {1} sale corriendo sin dejar de gritar.',
      bonus: 1.2 * m, ps: [a, b] }) },
  { rasgo: 'torpeza', n: 1, peso: 1,
    run: (a, b, H) => {
      const arma = H.item(a, 'arma');
      return H.hacer(`{1} se tropieza con su propia sombra y rueda por una ladera${arma ? '. Su arma acaba en el río' : ''}.`, [a], () => {
        H.stat(a, 'salud', -15); H.est(a, 'cojera', 1); if (arma) H.quitar(a, 'arma');
      });
    } },
  { rasgo: 'torpeza', n: 1, peso: .8, fases: ['dia', 'arena'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} intenta cruzar un tronco sobre un barranco…',
      ok: '…resbala y cae al vacío.', ko: '…resbala, pero se agarra a una raíz en el último segundo.',
      p: .25 * m, tipo: 'caida', koFx: () => H.est(a, 'cojera', 1) }) },
  { rasgo: 'hambre', peso: 1.5,
    objetivo: (b, a, H) => H.aliados(a, b) && !H.item(b, 'comida') ? 0 : 1 + 2 * H.tm(b, 'sangre_fria') + 2 * H.tm(b, 'traicion') + H.item(b, 'comida'),
    cond: (a) => a.hambre >= 35,
    run: (a, b, H) => {
      const malo = H.tm(b, 'sangre_fria') + H.tm(b, 'traicion') + (H.aggro(b) > 1.3 ? 1 : 0);
      if (malo && H.rnd() < .5 + .2 * malo) {
        return H.atacar(b, a, {
          txt: '{1} tiene tanta hambre que le suplica comida a {2}. {2} le ofrece un poco…',
          ok: '…y aprovecha que está distraído comiendo para eliminarle.',
          ko: '…e intenta apuñalarle, pero {1} sale corriendo con la comida en la boca.',
          bonus: 1 + 1.5 * H.tm(b, 'sangre_fria'), ps: [a, b], koFx: () => { H.stat(a, 'hambre', -15); H.est(a, 'desconfianza', 1); } });
      }
      const da = H.item(b, 'comida') || H.rnd() < .5;
      return H.hacer(da ? '{1} le suplica comida a {2}, que acaba compartiendo la suya.' : '{1} le suplica comida a {2}, que le dice que no. Su estómago ruge toda la tarde.', [a, b], () => {
        if (da) { H.quitar(b, 'comida'); H.stat(a, 'hambre', -30); } else { H.stat(a, 'cordura', -1); H.stat(a, 'hambre', 5); }
      });
    } },
  { rasgo: 'hambre', n: 1, peso: .8, cond: (a) => a.hambre >= 30,
    run: (a, b, H) => {
      const mal = H.rnd() < .5;
      return H.hacer(mal ? '{1} se come las bayas que encuentra sin mirar mucho. Error.' : '{1} se come una bolsa entera de cosas que encontró en el suelo. Sorprendentemente, bien.', [a], () => {
        H.stat(a, 'hambre', -20); if (mal) H.est(a, 'intoxicacion', 2);
      });
    } },
  { rasgo: 'alergias', peso: 1.1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H, m) => H.atacar(b, a, {
      txt: '{1} se esconde perfectamente… hasta que estornuda. {2} le oye…',
      ok: '…y no le da tiempo a estornudar otra vez.', ko: '…pero {1} huye entre estornudos y lágrimas.',
      bonus: m, ps: [a, b] }) },
  { rasgo: 'alergias', n: 1, peso: .7,
    run: (a, b, H) => H.hacer('{1} pasa el día con los ojos hinchados por el polen. No ve nada.', [a], () => {
      H.est(a, 'malafama', 1); H.stat(a, 'punt', -1);
    }) },
  { rasgo: 'lentitud', peso: 1.3,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : H.aggro(b),
    run: (a, b, H, m) => H.atacar(b, a, {
      txt: '{2} persigue a {1}, que corre todo lo que puede… que no es mucho.',
      ok: '{2} le alcanza en segundos.', ko: '{1} se mete en un tronco hueco y {2} pasa de largo.',
      bonus: 1.5 * m, ps: [a, b] }) },
  { rasgo: 'miedo_agua', n: 1, peso: .9,
    run: (a, b, H) => H.hacer('{1} se niega a cruzar el río y da un rodeo de horas.', [a], () => {
      H.stat(a, 'hambre', 15); H.est(a, 'agotamiento', 1);
    }) },
  { rasgo: 'miedo_agua', n: 1, peso: .8, fases: ['dia', 'arena'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} reúne valor para cruzar el río por fin…',
      ok: '…pero entra en pánico en mitad de la corriente y se hunde.', ko: '…y llega a la otra orilla temblando y medio ahogado.',
      p: .22 * m, tipo: 'agua', koFx: () => H.est(a, 'hipotermia', 1) }) },
  { rasgo: 'sueno_profundo', peso: 1.2, fases: ['noche'],
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1,
    run: (a, b, H, m) => {
      if (H.aggro(b) >= 1.25) {
        return H.atacar(b, a, {
          txt: '{2} encuentra a {1} profundamente dormido…',
          ok: '…no llega a despertar.', ko: '…pero {1} se despierta de golpe y escapa con un corte.',
          bonus: 1.5 * m, tags: ['sueno'], ps: [a, b] });
      }
      return H.hacer('{1} duerme tan profundo que {2} le roba todo lo que tiene y ni se entera.', [a, b], () => {
        for (const k of H.cosas(a)) H.mover(a, b, k);
        H.est(a, 'paranoia', 1);
      });
    } },
  { rasgo: 'cobardia', peso: 1.4,
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 : 0,
    run: (a, b, H) => H.hacer('Atacan a {2} y pide ayuda a gritos, pero {1} sale corriendo y le deja tirado.', [a, b], () => {
      H.romper(a, b); H.est(b, 'desconfianza', 1); H.stat(b, 'salud', -15); H.est(b, 'herida', 1); H.odia(b, a); H.est(a, 'solitario', 1);
    }) },
  { rasgo: 'traicion', peso: 1.5,
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 + (100 - b.salud) / 30 : 0,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} espera a que {2} se duerma para traicionarle…',
      ok: '…y lo hace. Se queda con todas sus cosas.', ko: '…pero {2} se despierta, ve el cuchillo y huye. Ya no se fía de nadie.',
      bonus: 1.5 * m, okFx: () => { for (const k of H.cosas(b)) H.mover(b, a, k); } }) },
  { rasgo: 'confianza_ciega', peso: 1.3,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1 + 2 * H.tm(b, 'traicion') + 2 * H.tm(b, 'sangre_fria') + H.lvl(b, 'traidor'),
    run: (a, b, H, m) => {
      if (H.tm(b, 'traicion') + H.tm(b, 'sangre_fria') + H.lvl(b, 'traidor') > 0 && H.rnd() < .6) {
        return H.atacar(b, a, {
          txt: '{1} acepta sin pensarlo la alianza que le ofrece {2}…',
          ok: '…y {2} le apuñala esa misma noche.', ko: '…y {2} intenta matarle esa noche, pero falla. {1} por fin aprende la lección.',
          bonus: 1.5 * m, ps: [a, b], koFx: () => H.est(a, 'desconfianza', 1) });
      }
      return H.hacer('{1} se fía de {2} y le deja vigilando sus cosas. Al despertar, {2} y sus cosas han desaparecido.', [a, b], (T) => {
        for (const k of H.cosas(a)) H.mover(a, b, k);
        H.ally(T, [a, b]); H.betray(T, b, a); H.odia(a, b);
      });
    } },
  { rasgo: 'distraccion', n: 1, peso: 1, fases: ['dia', 'noche', 'banquete', 'arena'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} va pensando en su próxima partida de PEAK…',
      ok: '…y no ve la trampa que tiene delante.', ko: '…y pisa una trampa, aunque solo le atrapa el pie.',
      p: .2 * m, tipo: 'trampa', koFx: () => H.est(a, 'cojera', 1) }) },
  { rasgo: 'distraccion', n: 1, peso: .8,
    run: (a, b, H) => H.hacer('{1} se queda mirando una mariposa y se olvida la mochila en algún sitio.', [a], () => {
      for (const k of H.cosas(a)) H.quitar(a, k);
      H.stat(a, 'cordura', -1);
    }) },
  { rasgo: 'ego', peso: 1.4,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : Math.max(.2, H.power(b) - 3),
    run: (a, b, H) => H.duelo(a, b, {
      txt: '{1} reta a {2} a un duelo para demostrar quién manda…',
      a: '…y gana. Su ego no cabe en la arena.', b: '…y lo pierde. Fue su último duelo.' }) },
  { rasgo: 'desorientacion', n: 1, peso: 1,
    run: (a, b, H) => H.hacer('{1} se pierde y camina en círculos todo el día.', [a], () => {
      H.stat(a, 'hambre', 20); H.est(a, 'agotamiento', 1); H.stat(a, 'cordura', -1);
    }) },
  { rasgo: 'desorientacion', n: 1, peso: .7, fases: ['dia', 'noche', 'arena'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} cree que va hacia el campamento, pero va directo a la zona de los mutos…',
      ok: '…y ya no sale de allí.', ko: '…y sale corriendo con un mordisco en la pierna.',
      p: .2 * m, tipo: 'bestia', koFx: () => { H.est(a, 'herida', 1); H.est(a, 'cojera', 1); } }) },
  { rasgo: 'panico', n: 1, peso: 1.2, fases: ['sangre', 'dia', 'arena', 'banquete'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} entra en pánico y echa a correr sin mirar…',
      ok: '…directo a un barranco.', ko: '…y acaba rodando por una ladera, lleno de rasguños.',
      p: .2 * m, tipo: 'caida', koFx: () => H.stat(a, 'salud', -10) }) },
  { rasgo: 'rencor', peso: 1.3,
    objetivo: (b, a, H) => H.odiaA(a, b) ? 6 : H.aliados(a, b) ? 0 : .3,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: H.odiaA(a, b) ? '{1} no ha olvidado lo que le hizo {2}. Le busca durante horas…' : '{1} decide que {2} le cae mal. Muy mal…',
      ok: '…y se venga.', ko: '…pero {2} le ve venir. La venganza tendrá que esperar.',
      bonus: 1 + .7 * m }) },
  { rasgo: 'curiosidad', n: 1, peso: 1.2,
    run: (a, b, H, m) => H.rnd() < .5
      ? H.hacer('{1} abre una caja misteriosa: ¡está llena de provisiones!', [a], () => { H.give(a, 'comida'); H.give(a, 'botiquin'); })
      : H.peligro(a, {
        txt: '{1} abre una caja misteriosa…',
        ok: '…era una trampa explosiva.', ko: '…casi le explota en la cara. Solo se quema las cejas.',
        p: .3 * m, tipo: 'explosion', koFx: () => H.est(a, 'quemaduras', 1) }) },
  { rasgo: 'curiosidad', n: 1, peso: .8, fases: ['noche'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: '{1} sigue unas luces raras entre los árboles…',
      ok: '…y nunca vuelve.', ko: '…y vuelve corriendo, pálido, sin saber qué ha visto.',
      p: .2 * m, tipo: 'otro', koFx: () => { H.est(a, 'paranoia', 2); H.stat(a, 'cordura', -2); } }) },
  { rasgo: 'mala_suerte', n: 1, peso: 1,
    run: (a, b, H) => {
      const r = H.rnd() < .5;
      return H.hacer(r ? 'Un rayo cae a dos metros de {1}. Se le queda el pelo de punta.' : 'A {1} se le rompe la mochila y pierde todo lo que llevaba.', [a], () => {
        if (r) { H.stat(a, 'salud', -10); H.est(a, 'quemaduras', 1); } else for (const k of H.cosas(a)) H.quitar(a, k);
      });
    } },
  { rasgo: 'mala_suerte', n: 1, peso: .8, fases: ['dia', 'noche', 'arena'],
    run: (a, b, H, m) => H.peligro(a, {
      txt: 'Una rama enorme se desprende justo encima de {1}…',
      ok: '…y no le da tiempo a apartarse.', ko: '…y le golpea en la espalda.',
      p: .18 * m, tipo: 'caida', koFx: () => H.est(a, 'herida', 1) }) },
  { rasgo: 'impulsividad', peso: 1.4,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 1,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} ve a {2} y se lanza a por {2} sin pensar…',
      ok: '…y le sale bien.', ko: '…pero {2} se defiende y le devuelve el golpe.',
      bonus: .3 * m, koFx: () => { H.stat(a, 'salud', -18); H.est(a, 'herida', 1); H.odia(b, a); } }) },
  { rasgo: 'mala_vista', peso: 1.2,
    objetivo: (b, a, H) => H.aliados(a, b) ? 1 : 0,
    run: (a, b, H) => H.hacer('{1} confunde a {2} con un enemigo y le dispara. Le da.', [a, b], () => {
      H.stat(b, 'salud', -22); H.est(b, 'herida', 1); H.est(b, 'desconfianza', 1); H.stat(a, 'cordura', -1);
    }) },

  // ===================== Estados =====================
  { estado: 'cojera', objetivoEstado: true, peso: 1.6, cond: (a, H) => H.aggro(a) >= 1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 3 * H.lvl(b, 'cojera'),
    run: (a, b, H) => H.atacar(a, b, {
      txt: '{1} ve que {2} cojea y no puede correr…',
      ok: '…le alcanza en segundos.', ko: '…pero {2} se defiende con un palo y le espanta.',
      bonus: 1 + 1.2 * H.lvl(b, 'cojera') }) },
  { estado: 'herida', objetivoEstado: true, peso: .7, cond: (a, H) => H.aggro(a) >= 1,
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 2 * H.lvl(b, 'herida'),
    run: (a, b, H) => H.atacar(a, b, {
      txt: '{1} sigue el rastro de sangre que va dejando {2}…',
      ok: '…y le encuentra demasiado débil para luchar.', ko: '…pero {2} le despista cruzando el río.',
      bonus: 1 + H.lvl(b, 'herida') }) },
  { estado: 'venganza', peso: 2,
    objetivo: (b, a, H) => H.venga(a, b) ? 6 : 0,
    run: (a, b, H, m) => H.atacar(a, b, {
      txt: '{1} encuentra por fin a {2}, quien acabó con su aliado…',
      ok: '…y se cobra su venganza.', ko: '…pero {2} vuelve a escapar. Esto no ha terminado.',
      bonus: 1 + m }) },
  { estado: 'traidor', objetivoEstado: true, peso: 1, cond: (a, H) => !H.tm(a, 'traicion'),
    objetivo: (b, a, H) => H.aliados(a, b) ? 0 : 2 * H.lvl(b, 'traidor'),
    run: (a, b, H) => H.atacar(a, b, {
      txt: '{1} reconoce a {2}, el traidor del que todos hablan, y decide darle una lección…',
      ok: '…definitiva.', ko: '…pero {2} se escabulle como la serpiente que es.',
      bonus: 1 }) },
  { estado: 'asesino', peso: 1.1, cond: (a, H) => H.lvl(a, 'asesino') >= 2,
    objetivo: (b, a, H) => !H.aliados(a, b) && H.cosas(b).length ? 1 : 0,
    run: (a, b, H) => H.hacer('{2} ve acercarse a {1}, que ya lleva varias víctimas, y huye aterrorizado dejando su mochila.', [a, b], () => {
      for (const k of H.cosas(b)) H.mover(b, a, k);
      H.est(b, 'paranoia', 1);
    }) },
  { estado: 'locura', peso: 1.3,
    objetivo: (b, a, H) => H.aliados(a, b) ? .3 : 1,
    run: (a, b, H) => H.atacar(a, b, {
      txt: '{1}, fuera de sí, se lanza contra {2} gritando cosas sin sentido…',
      ok: '…y nadie sabe muy bien qué ha pasado.', ko: '…{2} consigue quitárselo de encima y huir.',
      bonus: .5 }) },
  { estado: 'hambre', peso: 1.3, cond: (a) => a.hambre >= 70,
    objetivo: (b, a, H) => H.item(b, 'comida') ? 2 : 0,
    run: (a, b, H) => H.hacer('{1} está tan desesperado de hambre que le roba la comida a {2} y se la come allí mismo.', [a, b], () => {
      H.quitar(b, 'comida'); H.stat(a, 'hambre', -40); H.odia(b, a); if (H.aliados(a, b)) H.est(b, 'desconfianza', 1);
    }) },
], 'REACCIONES');
