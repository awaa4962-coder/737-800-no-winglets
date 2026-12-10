import {addFinishes,preparePBRTextures} from './surface-finishes.js';
export {pbr} from './surface-finishes.js';

// These finishes only occur inside opened cowls and service panels, or on
// ground equipment. Keep their catalogue and raster jobs off the first frame.
const equipment={
  foil:['foil',0xc0c1b8,.87,.70],'silver-band':['prism',0xd2d9d5,.48,.41],
  canvas:['canvas',0xc62930,.03,.98],rubber:['ribbed',0x343532,.02,.96],
  yellow:['primer',0xe7b240,.16,.74],'yellow-rubber':['ribbed',0xdcae2f,.03,.94],
  'black-web':['canvas',0x2d3031,.035,.96],'orange-canvas':['canvas',0xec5034,.035,.94]
};
addFinishes(equipment);
export const prepareMaintenanceTextures=()=>preparePBRTextures(Object.keys(equipment));
