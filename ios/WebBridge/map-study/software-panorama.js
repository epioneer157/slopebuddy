/* global THREE */

// The same orthographic camera and terrain are also usable through Canvas 2D.
class SugarCanvas {
  constructor(canvas, snow, data, elevation, trees) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    this.snow = snow;
    this.elevation = elevation;
    this.trees = trees;
    this.grid = 35;
    this.terrain = [];
    this.cells = [];
    this.buildings = data.buildings;
    this.forest = data.trees.filter((tree, index) => index % 3 === 0);
    const [west, east, north, south] = data.extent;
    this.extent=data.extent;
    for (let j = 0; j <= this.grid; j++) {
      for (let i = 0; i <= this.grid; i++) {
        const x = west + (east - west) * i / this.grid;
        const z = north + (south - north) * j / this.grid;
        this.terrain.push([x, elevation(x, z), z]);
        if (j < this.grid && i < this.grid) {
          const a = j * (this.grid + 1) + i;
          const b = a + this.grid + 1;
          this.cells.push({i, j, vertices: [a, a + 1, b, b + 1]});
        }
      }
    }
    this.matrix = new THREE.Matrix4();
    this.forward = new THREE.Vector3();
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    this.ratio = Math.min(devicePixelRatio, 1.4);
    this.canvas.width = Math.round(w * this.ratio);
    this.canvas.height = Math.round(h * this.ratio);
  }

  project(x, y, z) {
    const m = this.matrix.elements;
    return [(m[0] * x + m[4] * y + m[8] * z + m[12] + 1) * this.w / 2,
      (1 - (m[1] * x + m[5] * y + m[9] * z + m[13])) * this.h / 2,
      m[2] * x + m[6] * y + m[10] * z + m[14]];
  }

  surfaceHeight(x,z) {
    const [west,east,north,south]=this.extent;
    const clamp=t=>Math.min(this.grid,Math.max(0,t));
    const gx=clamp((x-west)/(east-west)*this.grid);
    const gz=clamp((z-north)/(south-north)*this.grid);
    const i=Math.min(this.grid-1,Math.floor(gx));
    const j=Math.min(this.grid-1,Math.floor(gz));
    const dx=gx-i,dz=gz-j;
    const a=j*(this.grid+1)+i,b=a+this.grid+1;
    if(dx+dz<=1)return this.terrain[a][1]*(1-dx-dz)+this.terrain[a+1][1]*dx+this.terrain[b][1]*dz;
    return this.terrain[b+1][1]*(dx+dz-1)+this.terrain[a+1][1]*(1-dz)+this.terrain[b][1]*(1-dx);
  }

  onHill(x, z, offset = 0) {
    return this.project(x, this.elevation(x, z) + offset, z);
  }

  visible(x, z, offset) {
    const y = this.elevation(x, z) + offset;
    for (const step of [17, 38, 70, 115, 185, 285, 455, 680]) {
      if (this.elevation(x - this.forward.x * step, z - this.forward.z * step) > y - this.forward.y * step) {
        return false;
      }
    }
    return true;
  }

  triangle(nodes, corners, sx, sy, sw, sh) {
    const [a, b, c] = nodes, [u, v, w] = corners;
    const ctx = this.context;
    const scale = this.ratio;
    const vector = (axis, t) => (b[axis] - a[axis]) * t[0] + (c[axis] - a[axis]) * t[1];
    const du = [v[0] - u[0], w[0] - u[0]], dv = [v[1] - u[1], w[1] - u[1]];
    const det = du[0] * dv[1] - du[1] * dv[0];
    if (Math.abs(det) < .01) return;
    const s = [dv[1] / det, -dv[0] / det], t = [-du[1] / det, du[0] / det];
    const ax = vector(0, s), ay = vector(1, s), bx = vector(0, t), by = vector(1, t);
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
    ctx.save();
    ctx.beginPath();
    nodes.forEach(([x, y], index) => {
      const d = Math.max(1, Math.hypot(x - cx, y - cy));
      ctx[index ? 'lineTo' : 'moveTo'](x + (x - cx) * .95 / d, y + (y - cy) * .95 / d);
    });
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(ax * scale, ay * scale, bx * scale, by * scale,
      (a[0] - ax * u[0] - bx * u[1]) * scale, (a[1] - ay * u[0] - by * u[1]) * scale);
    // Include the neighboring texels so adjacent projected cells cover their antialiased edges.
    const sourceX = Math.max(0, sx - 2), sourceY = Math.max(0, sy - 2);
    const sourceW = Math.min(this.snow.naturalWidth, sx + sw + 2) - sourceX;
    const sourceH = Math.min(this.snow.naturalHeight, sy + sh + 2) - sourceY;
    ctx.drawImage(this.snow, sourceX, sourceY, sourceW, sourceH,
      sourceX - sx, sourceY - sy, sourceW, sourceH);
    ctx.restore();
  }

  draw(camera) {
    const ctx = this.context;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    camera.getWorldDirection(this.forward);
    const projected = this.terrain.map(point => this.project(...point));
    for (const cell of this.cells) cell.distance = cell.vertices.reduce((s, id) => s + projected[id][2], 0);
    this.cells.sort((a, b) => b.distance - a.distance);
    const sw = this.snow.naturalWidth / this.grid, sh = this.snow.naturalHeight / this.grid;
    for (const {i, j, vertices} of this.cells) {
      const [a, b, c, d] = vertices.map(id => projected[id]);
      const px = [a[0], b[0], c[0], d[0]], py = [a[1], b[1], c[1], d[1]];
      if (Math.min(...px) > this.w || Math.max(...px) < 0 || Math.min(...py) > this.h || Math.max(...py) < 0) continue;
      this.triangle([a, b, c], [[0, 0], [sw, 0], [0, sh]], i * sw, j * sh, sw, sh);
      this.triangle([b, d, c], [[sw, 0], [sw, sh], [0, sh]], i * sw, j * sh, sw, sh);
    }
    this.drawForest();
    this.drawBuildings();
  }

  drawForest() {
    const ctx = this.context;
    const visibleTrees = [];
    for (const [x, z, size, type] of this.forest) {
      const point = this.onHill(x, z);
      if (point[0] < -10 || point[0] > this.w + 10 || point[1] < -10 || point[1] > this.h + 10 ||
          !this.visible(x, z, size * .65)) continue;
      visibleTrees.push([point, this.onHill(x, z, size * 2.35), type]);
    }
    visibleTrees.sort((a, b) => b[0][2] - a[0][2]);
    for (const [[x, y], [_, vy], type] of visibleTrees) {
      const h = Math.max(4.3, y - vy) * 1.18, w = h * .43;
      ctx.fillStyle = this.trees[type][0];
      ctx.beginPath();
      ctx.moveTo(x, y - h);
      ctx.lineTo(x - w * .61, y - h * .5);
      ctx.lineTo(x - w * .35, y - h * .54);
      ctx.lineTo(x - w, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w * .36, y - h * .54);
      ctx.lineTo(x + w * .61, y - h * .5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = this.trees[type][2];
      ctx.beginPath();
      ctx.moveTo(x, y - h);
      ctx.lineTo(x - w * .54, y - h * .51);
      ctx.lineTo(x + w * .22, y - h * .64);
      ctx.closePath();
      ctx.fill();
    }
  }

  drawBuildings() {
    const ctx = this.context;
    const footprint = this.buildings.map(points => {
      const [x, z] = points[0];
      return {points, d: this.onHill(x, z)[2]};
    }).sort((a, b) => b.d - a.d);
    for (const {points} of footprint) {
      const [x, z] = points[0];
      if (!this.visible(x, z, 8)) continue;
      const roof = points.map(([x, z]) => this.onHill(x, z, 11));
      const ground = points.map(([x, z]) => this.onHill(x, z));
      const polygon = (vertices, color) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        vertices.forEach(([px, py], index) => ctx[index ? 'lineTo' : 'moveTo'](px, py));
        ctx.closePath();
        ctx.fill();
      };
      roof.forEach((a, index) => {
        const j = (index + 1) % roof.length;
        polygon([a, roof[j], ground[j], ground[index]], '#637f96');
      });
      polygon(roof, '#eefaff');
    }
  }
}
