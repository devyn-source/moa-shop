// Previews are intentionally outside the commerce and checkout catalog.
import type { Studio3DStyle, StudioDetail } from "./studio3d";

export type DevelopmentStyle = {
  slug: string; code: string; name: string; description: string;
  fit: string; fabric: Studio3DStyle["fabric"]; colours: [string, string][]; details: StudioDetail[];
};
function detail(label: string, target: StudioDetail["target"], az: number, elevation: number, size: number): StudioDetail {
  return {label, target, az, elevation, width:size, height:size};
}
const black: [string,string] = ["Jet Black","#1F1F23"];
const navy: [string,string] = ["Navy","#263556"];
const forest: [string,string] = ["Forest","#264E36"];
export const developments: DevelopmentStyle[] = [
  {slug:"five-panel-snapback",code:"CAP101",name:"Five Panel Snapback",fabric:"twill",
   description:"Cotton twill with a single front panel, a gently curved peak and an adjustable snap closure.",
   fit:"One size",colours:[black,["Bone","#D6D1C0"],navy,forest],
   details:[detail("Crown",[0,2.3,3.2],24,10,6),detail("Peak",[0,0,5],-15,34,7),detail("Closure",[0,.48,-3.46],168,4,5)]},
  {slug:"hooded-petrol-jacket",code:"HJK101",name:"Hooded Canvas Jacket",fabric:"canvas",
   description:"A cropped canvas jacket with a plaid lining, metal zip, split pouch pocket and deep rib waistband.",
   fit:"Size M",colours:[["Khaki","#C9AE8B"],black,forest,navy],
   details:[detail("Hood",[0,27.4,2],14,9,16),detail("Zip",[0,19,3],-12,0,10),detail("Pocket",[5,6,2.7],9,0,11)]},
  {slug:"quarter-zip",code:"QZP101",name:"Oversized Quarter Zip",fabric:"fleece",
   description:"Brushed French terry with dropped shoulders, a stand collar and ribbed cuffs and hem.",
   fit:"Size M",colours:[["Vintage Black","#373538"],["Bone","#D6D1C0"],navy,forest],
   details:[detail("Collar",[0,25,2.5],18,13,12),detail("Zip",[0,21,2.2],-9,0,10),detail("Cuff",[12,0,1.7],26,0,9)]}
];
export function previewConfig(s: DevelopmentStyle): Studio3DStyle {
  return {sample:true,details:s.details,model:"/studio3d/development/"+s.slug+".glb?v=1",
    fabric:s.fabric, tileIn:1.25,relief:.83,roughness:.91,sheen:.26,polar:s.fabric==="twill"?80:90,backdropShadow:true};
}
export function previewCard(s: DevelopmentStyle) {
  const colours = s.colours.map(([label,hex])=>{
    const root="/studio3d/development/"+s.code+"-"+hex.slice(1);
    return {label,hex,front:root+"-front.webp",back:root+"-back.webp",href:"/preview/"+s.slug+"?colour="+hex.slice(1)};
  });
  return {slug:s.slug,name:s.name,lead:0,colours,front:colours[0].front,back:colours[0].back,preview:true as const};
}
