// Previews are intentionally outside the commerce and checkout catalog.
import { pulloverFinish, type Studio3DStyle, type StudioDetail } from "./studio3d";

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
   details:[detail("Crown",[0,2.06,3.32],24,10,6.4),detail("Peak",[0,.03,4.86],-15,34,8.3),detail("Closure",[0,.54,-3.42],168,4,5.4)]},
  {slug:"hooded-petrol-jacket",code:"HJK101",name:"Hooded Canvas Jacket",fabric:"canvas",
   description:"A cropped canvas jacket with a plaid lining, brass zip, split pouch pocket and ribbed waistband.",
   fit:"Size M",colours:[["Khaki","#C9AE8B"],black,forest,navy],
   details:[detail("Hood",[0,28.16,2],14,9,16.8),detail("Zip",[0,21,4.6],-12,0,10.2),detail("Pocket",[3.73,5.38,4.3],9,0,12)]},
  {slug:"quarter-zip",code:"QZP101",name:"Oversized Quarter Zip",fabric:"fleece",
   description:"A fleece pullover with a stand collar lined in matching thermal knit, inset metal quarter zip, dropped shoulders and rib-knit cuffs and hem.",
   fit:"Size M",colours:[navy,["Bone","#D6D1C0"],["Vintage Black","#373538"],forest],
   details:[detail("Collar",[0,25.45,1.2],18,13,11.5),detail("Zip",[0,21.32,2.67],-9,0,10),detail("Cuff",[12,.31,1.1],26,0,7.72)]}
];
const version = (s: DevelopmentStyle) => s.code === "CAP101" ? 3 : s.code === "HJK101" ? 7 : 6;
export function previewConfig(s: DevelopmentStyle): Studio3DStyle {
  return {sample:true,details:s.details,model:"/studio3d/development/"+s.slug+".glb?v="+version(s),
    fabric:s.fabric, tileIn:s.fabric==="twill"?1.02:1.25,relief:s.fabric==="twill"?.52:.64,roughness:.91,sheen:s.fabric==="twill"?.07:.16,polar:s.fabric==="twill"?76.4:90,backdropShadow:true,
    ...(s.fabric==="fleece"?pulloverFinish:{})};
}
export function previewCard(s: DevelopmentStyle) {
  const colours = s.colours.map(([label,hex])=>{
    const root="/studio3d/development/"+s.code+"-"+hex.slice(1)+"-v"+version(s);
    return {label,hex,front:root+"-front.webp",back:root+"-back.webp",href:"/preview/"+s.slug+"?colour="+hex.slice(1)};
  });
  return {slug:s.slug,name:s.name,lead:0,colours,front:colours[0].front,back:colours[0].back,preview:true as const};
}
