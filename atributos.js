// Atributos del modo "Juegos del Hambre".
//  · RASGOS: los 2 buenos y 2 malos fijos de cada PNDJ (ASIGNACIONES). En cada partida cada rasgo
//    se aplica con una intensidad al azar (×0.5, ×1, ×1.5 o ×2).
//      st = cambios en estadísticas (todas empiezan en 5 y van de 0 a 10)
//      r  = riesgo por contexto (+0.5 = 50 % más peligro, −0.5 = la mitad). Contextos: pelea, accidente,
//           noche, sangre (Cornucopia), desastre y las etiquetas de los eventos (#agua, #caida, #veneno…)
//      x  = efectos especiales que usa el motor (hunger, dmg, heal, aggro, betray, loyal, sponsor, ally,
//           leader, noche, sangre, trampa, cordLoss, coward)
//  · ESTADOS: los 20 estados que se ganan jugando. Al llegar a su nivel máximo están "HASTA EL PALO".
//  · OBJETOS: lo que se puede llevar en la mochila.

const STATS = GUARDIA.sellar([
  ['fuerza', '👊', 'Fuerza'], ['vel', '👟', 'Velocidad'], ['punt', '🎯', 'Puntería'], ['sigilo', '👤', 'Sigilo'],
  ['ingenio', '🧠', 'Ingenio'], ['suerte', '✨', 'Suerte'], ['carisma', '💬', 'Carisma'], ['cordura', '💭', 'Cordura'],
], 'STATS');

const RASGOS = GUARDIA.sellar({
  // ---------- Buenos ----------
  fuerza:          { tipo: 'g', em: '💪', nombre: 'Fuerza bruta', st: { fuerza: 3 } },
  velocidad:       { tipo: 'g', em: '⚡', nombre: 'Velocidad de rayo', st: { vel: 3 }, r: { desastre: -.25, lento: -.6 } },
  punteria:        { tipo: 'g', em: '🎯', nombre: 'Puntería de élite', st: { punt: 3 } },
  resistencia:     { tipo: 'g', em: '🛡️', nombre: 'Resistencia de hierro', st: { fuerza: 1 }, r: { frio: -.4, herida: -.4, hambre: -.3 }, x: { dmg: -.25, hunger: -.2 } },
  sigilo:          { tipo: 'g', em: '🥷', nombre: 'Sigilo', st: { sigilo: 3 }, r: { pelea: -.15 } },
  agilidad:        { tipo: 'g', em: '🐈', nombre: 'Agilidad felina', st: { vel: 1 }, r: { caida: -.5, trampa: -.35 } },
  vision_nocturna: { tipo: 'g', em: '🦉', nombre: 'Visión nocturna', st: {}, r: { noche: -.25 }, x: { noche: 2 } },
  pulmones:        { tipo: 'g', em: '🫁', nombre: 'Pulmones de acero', st: {}, r: { agua: -.5, gas: -.6, fuego: -.2 } },
  estrategia:      { tipo: 'g', em: '♟️', nombre: 'Mente estratégica', st: { ingenio: 2 }, r: { trampa: -.3, orientacion: -.4 }, x: { trampa: 2 } },
  carisma:         { tipo: 'g', em: '😎', nombre: 'Carisma', st: { carisma: 3 }, x: { ally: .6, sponsor: .3 } },
  instinto:        { tipo: 'g', em: '🧭', nombre: 'Instinto de supervivencia', st: { ingenio: 1 }, r: { accidente: -.25, desastre: -.2, orientacion: -.5 }, x: { hunger: -.2 } },
  sangre_fria:     { tipo: 'g', em: '🧊', nombre: 'Sangre fría', st: { cordura: 2 }, r: { sangre: -.3 }, x: { sangre: 2, cordLoss: -.3 } },
  lealtad:         { tipo: 'g', em: '🤝', nombre: 'Lealtad', st: { carisma: 1 }, x: { loyal: 1, ally: .4 } },
  ingenio:         { tipo: 'g', em: '🔧', nombre: 'Ingenio', st: { ingenio: 3 }, r: { trampa: -.15 }, x: { trampa: 1 } },
  intuicion:       { tipo: 'g', em: '🔮', nombre: 'Intuición', st: {}, r: { traicion: -.6, trampa: -.3, sueno: -.25, curiosidad: -.3 } },
  plantas:         { tipo: 'g', em: '🌿', nombre: 'Conocimiento de plantas', st: {}, r: { veneno: -.7, avispas: -.25, herida: -.3 }, x: { heal: .5 } },
  patrocinadores:  { tipo: 'g', em: '🎁', nombre: 'Encanto con patrocinadores', st: { carisma: 1 }, x: { sponsor: 1.5 } },
  calma:           { tipo: 'g', em: '🧘', nombre: 'Calma absoluta', st: { cordura: 3 }, r: { desastre: -.2 }, x: { cordLoss: -.5 } },
  suerte:          { tipo: 'g', em: '🍀', nombre: 'Suerte divina', st: { suerte: 3 }, r: { accidente: -.25 } },
  liderazgo:       { tipo: 'g', em: '👑', nombre: 'Liderazgo', st: { carisma: 2 }, x: { leader: .25, ally: .5 } },
  // ---------- Malos ----------
  torpeza:         { tipo: 'b', em: '🍌', nombre: 'Torpeza', st: { vel: -1 }, r: { caida: .6, trampa: .4, accidente: .3 } },
  ronquidos:       { tipo: 'b', em: '😴', nombre: 'Ronquidos legendarios', st: {}, r: { sueno: .6, noche: .3 } },
  mala_vista:      { tipo: 'b', em: '👓', nombre: 'Mala vista', st: { punt: -3 }, r: { trampa: .2, distancia: .2 } },
  alergias:        { tipo: 'b', em: '🤧', nombre: 'Alergias', st: {}, r: { avispas: .8, veneno: .4 } },
  lentitud:        { tipo: 'b', em: '🐢', nombre: 'Lentitud', st: { vel: -3 }, r: { desastre: .3, lento: .8 } },
  hambre:          { tipo: 'b', em: '🍰', nombre: 'Hambre insaciable', st: {}, r: { veneno: .4, hambre: .5 }, x: { hunger: .45 } },
  miedo_agua:      { tipo: 'b', em: '🌊', nombre: 'Miedo al agua', st: {}, r: { agua: .8 } },
  sueno_profundo:  { tipo: 'b', em: '🛌', nombre: 'Sueño profundo', st: {}, r: { sueno: .6, noche: .2 } },
  cobardia:        { tipo: 'b', em: '🐔', nombre: 'Cobardía', st: { fuerza: -1 }, r: { sangre: .2 }, x: { aggro: -.5, coward: 1 } },
  traicion:        { tipo: 'b', em: '🗡️', nombre: 'Traición en la sangre', st: { carisma: -1 }, r: { pelea: .25, traicion: .2 }, x: { betray: 2 } },
  confianza_ciega: { tipo: 'b', em: '🙈', nombre: 'Confianza ciega', st: {}, r: { traicion: .8, trampa: .3, curiosidad: .2 } },
  distraccion:     { tipo: 'b', em: '🎮', nombre: 'Distracción crónica', st: {}, r: { accidente: .25, pelea: .15, distraccion: .9 } },
  ego:             { tipo: 'b', em: '🦚', nombre: 'Ego gigante', st: { carisma: -1 }, r: { pelea: .25 }, x: { aggro: .6 } },
  desorientacion:  { tipo: 'b', em: '🌀', nombre: 'Mala orientación', st: { ingenio: -1 }, r: { desastre: .35, orientacion: .9 } },
  panico:          { tipo: 'b', em: '😱', nombre: 'Pánico', st: { cordura: -2 }, r: { desastre: .3, sangre: .3 } },
  bocazas:         { tipo: 'b', em: '📢', nombre: 'Bocazas', st: { sigilo: -3 }, r: { pelea: .2 } },
  rencor:          { tipo: 'b', em: '😤', nombre: 'Rencor', st: { cordura: -1 }, r: { pelea: .2 }, x: { aggro: .35, cordLoss: .3 } },
  curiosidad:      { tipo: 'b', em: '🔦', nombre: 'Curiosidad peligrosa', st: {}, r: { trampa: .45, bestia: .3, curiosidad: .9 } },
  mala_suerte:     { tipo: 'b', em: '🐈‍⬛', nombre: 'Mala suerte', st: { suerte: -3 }, r: { accidente: .4 } },
  impulsividad:    { tipo: 'b', em: '💥', nombre: 'Impulsividad', st: { sigilo: -1 }, r: { pelea: .15 }, x: { aggro: .5 } },
}, 'RASGOS');

// bueno: si es positivo para quien lo tiene · tick: salud que quita por fase y nivel
// decay: niveles que pierde solo ("fase" cada fase, "noche" al dormir, "dia" al amanecer)
const ESTADOS = GUARDIA.sellar({
  desconfianza:  { em: '🤨', nombre: 'Desconfianza', max: 2, bueno: false, st: { carisma: -1 }, r: { traicion: -.35 }, desc: 'Le han traicionado. En el máximo no se alía con nadie.' },
  traidor:       { em: '🐍', nombre: 'Traidor', max: 3, bueno: false, st: { carisma: -1.5 }, r: { pelea: .15 }, desc: 'Ha traicionado a alguien. Nadie se fía y le buscan.' },
  cojera:        { em: '🦶', nombre: 'Cojera', max: 3, bueno: false, st: { vel: -2 }, r: { lento: .5, pelea: .3, caida: .3, desastre: .25 }, desc: 'Se torció algo. Mucho más lento y es presa fácil.' },
  herida:        { em: '🩸', nombre: 'Herida abierta', max: 3, bueno: false, tick: 6, st: { fuerza: -1 }, r: { herida: .6, pelea: .15 }, desc: 'Pierde salud cada fase y deja rastro de sangre.' },
  quemaduras:    { em: '♨️', nombre: 'Quemaduras', max: 2, bueno: false, tick: 4, st: { fuerza: -2 }, desc: 'Duelen y quitan fuerza.' },
  agotamiento:   { em: '🥱', nombre: 'Agotamiento', max: 3, bueno: false, decay: 'noche', st: { vel: -1, sigilo: -1, punt: -1 }, r: { accidente: .15, pelea: .1 }, desc: 'Necesita dormir.' },
  hipotermia:    { em: '🥶', nombre: 'Hipotermia', max: 2, bueno: false, tick: 5, st: { fuerza: -1, vel: -1 }, r: { frio: .6 }, desc: 'Pierde salud hasta entrar en calor.' },
  intoxicacion:  { em: '🤢', nombre: 'Intoxicación', max: 2, bueno: false, tick: 5, decay: 'fase', st: { punt: -2, fuerza: -1 }, desc: 'Algo le sentó fatal.' },
  paranoia:      { em: '😰', nombre: 'Paranoia', max: 3, bueno: false, decay: 'dia', st: { cordura: -1, carisma: -1 }, r: { sueno: -.2, traicion: -.15 }, desc: 'Duerme con un ojo abierto. Cuesta sorprenderle.' },
  adrenalina:    { em: '💢', nombre: 'Adrenalina', max: 2, bueno: true, decay: 'fase', st: { fuerza: 2, vel: 1 }, desc: 'Más fuerte y rápido durante un rato.' },
  cazador:       { em: '🍖', nombre: 'Cazador', max: 2, bueno: true, st: {}, r: { hambre: -.3 }, desc: 'Sabe conseguir comida. El hambre le sube más lento.' },
  favorito:      { em: '🌟', nombre: 'Favorito del público', max: 3, bueno: true, st: { carisma: .5 }, desc: 'Recibe más patrocinios.' },
  bendicion:     { em: '😇', nombre: 'Bendición', max: 2, bueno: true, st: { suerte: 1 }, desc: 'Se salvará del próximo accidente.' },
  superviviente: { em: '🏅', nombre: 'Superviviente nato', max: 3, bueno: true, st: {}, r: { desastre: -.2, accidente: -.1 }, desc: 'Ya ha escapado de la arena antes.' },
  trampero:      { em: '🪤', nombre: 'Trampero', max: 3, bueno: true, st: { ingenio: .5 }, desc: 'Sus trampas funcionan cada vez mejor.' },
  malafama:      { em: '📣', nombre: 'Llamativo', max: 3, bueno: false, st: { sigilo: -1 }, r: { pelea: .2 }, desc: 'Todo el mundo sabe dónde está.' },
  solitario:     { em: '🐺', nombre: 'Lobo solitario', max: 2, bueno: true, st: { sigilo: 1, carisma: -.5 }, desc: 'Va por libre.' },
  venganza:      { em: '😡', nombre: 'Sed de venganza', max: 3, bueno: true, st: { fuerza: 1 }, desc: 'Perdió a un aliado. Ahora va a por todas.' },
  asesino:       { em: '💀', nombre: 'Racha asesina', max: 3, bueno: true, st: { fuerza: .5, cordura: -.5 }, r: { pelea: .1 }, desc: 'Cada eliminación le hace más temido.' },
  locura:        { em: '🤪', nombre: 'Al borde de la locura', max: 1, bueno: false, st: { punt: -2, carisma: -2 }, r: { accidente: .3 }, desc: 'La arena le está afectando.' },
}, 'ESTADOS');

// st: estadísticas que da mientras lo tiene
const OBJETOS = GUARDIA.sellar({
  comida:   { em: '🥫', nombre: 'Provisiones' },
  arma:     { em: '🗡️', nombre: 'Arma', st: { fuerza: 2 } },
  arco:     { em: '🏹', nombre: 'Arco', st: { punt: 2 } },
  botiquin: { em: '🩹', nombre: 'Botiquín' },
  manta:    { em: '🧣', nombre: 'Manta' },
  gafas:    { em: '🥽', nombre: 'Gafas de visión nocturna' },
  mapa:     { em: '🗺️', nombre: 'Mapa', st: { ingenio: 1 } },
}, 'OBJETOS');

// Asignaciones (pndjs-atributos.json, 5 dic 2026). Quien no aparezca recibe rasgos al azar.
const ASIGNACIONES = GUARDIA.sellar({
  '795129671871889459': [['lealtad', 'pulmones'], ['rencor', 'ronquidos']],
  '758731316031389766': [['lealtad', 'sangre_fria'], ['confianza_ciega', 'bocazas']],
  '1074836341101174847': [['agilidad', 'lealtad'], ['panico', 'mala_suerte']],
  '889998412806750248': [['carisma', 'calma'], ['mala_vista', 'traicion']],
  '770173860594188319': [['sigilo', 'lealtad'], ['mala_vista', 'alergias']],
  '879262973141594143': [['fuerza', 'resistencia'], ['desorientacion', 'confianza_ciega']],
  '1408290948030533673': [['sigilo', 'vision_nocturna'], ['torpeza', 'hambre']],
  '1092105629641998468': [['lealtad', 'calma'], ['mala_suerte', 'mala_vista']],
  '772582482628968459': [['carisma', 'plantas'], ['mala_suerte', 'impulsividad']],
  '722566705766989847': [['suerte', 'intuicion'], ['panico', 'torpeza']],
  '717365169629560843': [['ingenio', 'estrategia'], ['mala_vista', 'traicion']],
  '1054195541992558713': [['punteria', 'instinto'], ['hambre', 'curiosidad']],
  '933783834900725770': [['sigilo', 'punteria'], ['mala_vista', 'desorientacion']],
  '1056925638017155182': [['agilidad', 'velocidad'], ['bocazas', 'impulsividad']],
  '469300415511396352': [['liderazgo', 'patrocinadores'], ['distraccion', 'curiosidad']],
  '1245218932890140726': [['velocidad', 'intuicion'], ['traicion', 'cobardia']],
  '402136282169344000': [['liderazgo', 'carisma'], ['miedo_agua', 'sueno_profundo']],
  '475015470605402123': [['punteria', 'instinto'], ['ego', 'distraccion']],
  '617548202975166464': [['vision_nocturna', 'patrocinadores'], ['distraccion', 'miedo_agua']],
  '1383614689065566258': [['estrategia', 'resistencia'], ['lentitud', 'bocazas']],
  '692424565707636771': [['agilidad', 'patrocinadores'], ['traicion', 'cobardia']],
  '1512533894946357464': [['lealtad', 'estrategia'], ['torpeza', 'mala_vista']],
  '1083180817095856250': [['sangre_fria', 'patrocinadores'], ['mala_vista', 'ego']],
  '1389009575377899601': [['intuicion', 'lealtad'], ['bocazas', 'impulsividad']],
  '1381041926609834067': [['pulmones', 'ingenio'], ['cobardia', 'traicion']],
  '1245140549414162432': [['patrocinadores', 'suerte'], ['traicion', 'rencor']],
  '498944762917945344': [['ingenio', 'lealtad'], ['confianza_ciega', 'rencor']],
  '1222739401063268402': [['lealtad', 'carisma'], ['distraccion', 'alergias']],
  '948675517534593114': [['resistencia', 'intuicion'], ['torpeza', 'distraccion']],
  '644312172112904228': [['intuicion', 'instinto'], ['distraccion', 'bocazas']],
  '795702189485719572': [['instinto', 'velocidad'], ['ronquidos', 'sueno_profundo']],
  '1182506770069983255': [['estrategia', 'carisma'], ['traicion', 'cobardia']],
}, 'ASIGNACIONES');
