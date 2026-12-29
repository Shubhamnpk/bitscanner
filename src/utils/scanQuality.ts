import { clamp } from './cvGeometry';

/** Local paper estimate from a robust bright percentile; bounded grid memory. */
export function normalizeScanLighting(data: Uint8ClampedArray, width: number, height: number, strength: number) {
  const cols = Math.max(8, Math.min(64, Math.round(width / 55)));
  const rows = Math.max(8, Math.min(64, Math.round(height / 55)));
  const grid = new Float32Array(cols * rows);
  const values: number[] = [];
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      values.length = 0;
      const x0 = Math.floor(gx * width / cols), x1 = Math.floor((gx + 1) * width / cols);
      const y0 = Math.floor(gy * height / rows), y1 = Math.floor((gy + 1) * height / rows);
      for (let y = y0; y < y1; y += Math.max(1, Math.floor((y1-y0)/9))) {
        for (let x = x0; x < x1; x += Math.max(1, Math.floor((x1-x0)/9))) {
          const i = (y*width+x)*4;
          if (data[i+3] > 128) values.push(.299*data[i]+.587*data[i+1]+.114*data[i+2]);
        }
      }
      values.sort((a,b)=>a-b);
      grid[gy*cols+gx] = Math.max(48, values[Math.floor((values.length-1)*.85)] ?? 255);
    }
  }
  // Edge-aware smoothing avoids dragging a bright region into a dark shadow.
  const smooth = new Float32Array(grid.length);
  for (let gy=0;gy<rows;gy++) for(let gx=0;gx<cols;gx++) {
    const center = grid[gy*cols+gx]; let sum=center*2, wt=2;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
      if(dx===0&&dy===0) continue;
      const val=grid[clamp(gy+dy,0,rows-1)*cols+clamp(gx+dx,0,cols-1)];
      const weight=1/(1+Math.abs(center-val)/18); sum+=val*weight; wt+=weight;
    }
    smooth[gy*cols+gx]=sum/wt;
  }
  const alpha=clamp(strength/100,0,1);
  for (let y=0;y<height;y++) {
    const gy=clamp((y+.5)*rows/height-.5,0,rows-1.001), iy=Math.floor(gy), fy=gy-iy;
    for(let x=0;x<width;x++) {
      const gx=clamp((x+.5)*cols/width-.5,0,cols-1.001), ix=Math.floor(gx), fx=gx-ix;
      const a=iy*cols+ix, b=a+cols;
      const paper=(smooth[a]*(1-fx)+smooth[a+1]*fx)*(1-fy)+(smooth[b]*(1-fx)+smooth[b+1]*fx)*fy;
      const gain=1+alpha*(Math.min(4.5,247/Math.max(48,paper))-1);
      const i=(y*width+x)*4;
      if(data[i+3]===0) continue;
      // Shared gain preserves ink hue, unlike independent channel clipping/normalization.
      for(let c=0;c<3;c++) data[i+c]=clamp(Math.round(data[i+c]*gain),0,255);
    }
  }
}
