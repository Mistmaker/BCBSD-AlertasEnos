import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scopedStationName,isCantonalStation} from '../src/station-names.js';
test('alcance territorial: estaciones externas siempre identificadas, sin duplicar etiqueta',()=>{
 assert.equal(scopedStationName('public-concordia','Concordia'),'Concordia (ref. San Jacinto del Búa)');
 assert.equal(scopedStationName('public-concordia','Concordia (ref. San Jacinto del Búa)'),'Concordia (ref. San Jacinto del Búa)');
 assert.equal(scopedStationName('public-mindo','Mindo'),'Mindo');
 assert.equal(scopedStationName('public-garita5','Portón del Consejo Provincial'),'Portón del Consejo Provincial');
 assert.equal(isCantonalStation('ambient-2'),true);assert.equal(isCantonalStation('public-concordia'),false);assert.equal(isCantonalStation('public-santaclara4'),true);
});
import {stationDisplayName} from '../src/station-names.js';
import {rainObservation} from '../src/rain-group.js';
test('nombre oficial completo: Santa María del Toachi en todas las rutas',()=>{
 assert.equal(stationDisplayName('ambient-5','Estación X-7 Santa del Toachi'),'Estación X-7 Santa María del Toachi');
 assert.equal(stationDisplayName('ambient-5','Estación X-7 Santa María del Toachi'),'Estación X-7 Santa María del Toachi');
 const t=new Date().toISOString();
 assert.equal(rainObservation({id:'ambient-5',name:'Estación X-7 Santa del Toachi',stale:false,observedAt:t,checkedAt:t,hourlyRain:22},Date.now()).name,'Estación X-7 Santa María del Toachi');
});
