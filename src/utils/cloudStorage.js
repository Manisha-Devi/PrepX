export function cloudStorage(bytes){
 if(!Number.isSafeInteger(bytes)||bytes<0)return "—";
 const units=["B","KB","MB","GB","TB","PB"];
 let n=bytes,i=0;
 while(n>=1000&&i<units.length-1){n/=1000;i++;}
 return Number(n.toFixed(2))+" "+units[i];
}
