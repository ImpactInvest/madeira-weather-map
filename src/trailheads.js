// Where each official route starts, for a "Directions" link to Google Maps.
// Start names are IFCN's own (início of each Percurso Pedestre Classificado, as listed by IFCN and
// visitmadeira.com), spelt as the map spells them. Coordinates are the end of the OpenStreetMap route that sits at that start, so the
// pin lands on the route itself. The Rabaçal routes share the Casa do Rabaçal, where they meet.
// A start the route itself does not touch says how to get from it to the route.
const RABACAL = { name: 'Casa do Rabaçal', lat: 32.75399, lon: -17.13297 };
const RUIVO = { name: 'Pico Ruivo', lat: 32.76026, lon: -16.94157, via: 'on foot via PR\u00a01.2' };

export const TRAILHEADS = {
  'Madeira PR 1': { name: 'Pico do Arieiro', lat: 32.73547, lon: -16.92873 },
  'Madeira PR 1.1': RUIVO,
  'Madeira PR 1.2': { name: 'Achada do Teixeira', lat: 32.7649, lon: -16.921 },
  'Madeira PR 1.3': RUIVO,
  'Madeira PR 2': { name: 'Curral das Freiras', lat: 32.74259, lon: -16.96604 },
  'Madeira PR 3': { name: 'Pico do Arieiro', lat: 32.73499, lon: -16.9286 },
  'Madeira PR 3.1': { name: 'Ribeira das Cales', lat: 32.70134, lon: -16.90301 },
  'Madeira PR 4': { name: 'Poço da Neve', lat: 32.72597, lon: -16.9247 },
  'Madeira PR 5': { name: 'Miradouro da Portela', lat: 32.74716, lon: -16.82576 },
  'Madeira PR 6': RABACAL,
  'Madeira PR 6.1': RABACAL,
  'Madeira PR 6.2': RABACAL,
  'Madeira PR 6.3': RABACAL,
  'Madeira PR 6.4': { name: 'Pico Gordo', lat: 32.76894, lon: -17.15361 },
  'Madeira PR 6.6': { name: 'Caldeira, on the ER 110', lat: 32.75372, lon: -17.14914 },
  'Madeira PR 6.7': RABACAL,
  'Madeira PR 6.8': RABACAL,
  'Madeira PR 7': { name: 'Ribeira da Cruz', lat: 32.82939, lon: -17.20839 },
  'Madeira PR 8': { name: 'Baía d’Abra', lat: 32.74326, lon: -16.70104 },
  'Madeira PR 9': { name: 'Queimadas', lat: 32.78371, lon: -16.90597 },
  'Madeira PR 10': { name: 'Ribeiro Frio', lat: 32.73518, lon: -16.88626 },
  'Madeira PR 11': { name: 'Ribeiro Frio', lat: 32.73538, lon: -16.88622 },
  'Madeira PR 12': { name: 'Boca da Corrida', lat: 32.71097, lon: -16.98685 },
  'Madeira PR 13': { name: 'Paul da Serra', lat: 32.76716, lon: -17.10771 },
  'Madeira PR 13.1': { name: 'Louro da Gota', lat: 32.77275, lon: -17.12267 },
  'Madeira PR 14': { name: 'Fanal', lat: 32.80617, lon: -17.1409 },
  'Madeira PR 15': { name: 'Curral Falso', lat: 32.82592, lon: -17.15793 },
  'Madeira PR 16': { name: 'Ginjas', lat: 32.77907, lon: -17.04932 },
  'Madeira PR 17': { name: 'Lombo do Mouro', lat: 32.74265, lon: -17.04473 },
  'Madeira PR 18': { name: 'Quebradas', lat: 32.81694, lon: -16.92462 },
  'Madeira PR 19': { name: 'Prazeres', lat: 32.75249, lon: -17.21693 },
  'Madeira PR 20': { name: 'Prazeres', lat: 32.74843, lon: -17.21012 },
  'Madeira PR 21': { name: 'Encumeada', lat: 32.75446, lon: -17.0189 },
  'Madeira PR 22': { name: 'Chão dos Louros', lat: 32.7604, lon: -17.01512 },
  'Madeira PR 23': { name: 'Azenha, Caniço', lat: 32.65818, lon: -16.84174 },
  'Madeira PR 27': { name: 'Bica da Cana', lat: 32.75751, lon: -17.05945 },
  'Madeira PR 28': { name: 'Fanal', lat: 32.80823, lon: -17.14232, via: 'first along PR\u00a013' }, // the route itself leaves PR 13 at a turn-off
  'Porto Santo PR 1': { name: 'ER 120, below Pico Branco', lat: 33.09668, lon: -16.31475 },
  'Porto Santo PR 2': { name: 'Moledo', lat: 33.09074, lon: -16.32746 },
  'Porto Santo PR 3': { name: 'Camacha', lat: 33.08382, lon: -16.34086 },
};

// Google Maps directions to a start: opens the Maps app on a phone, the web map on a laptop.
export const directionsUrl = (s) => `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`;
