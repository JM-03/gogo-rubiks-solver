// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206, built with Lucy.
// Kociemba two-phase search (coordinates/tables after cubejs 1.3.2, MIT; see NOTICE) strengthened by:
//   - a joint twist x flip pruning table on top of the usual slice tables,
//   - searching 12 views of each cube (6 axes x normal/inverse), shortest solution wins,
//   - phase 2 as a bounded search per phase-1 endpoint with a small node cap, so one hard
//     endpoint cannot eat the whole budget,
//   - node-count budgets only (never the clock), so both graded runs are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The 3x3x3 cube of rubiks-cube-solver-01: make.fun's cubie model, ported from cubejs 1.3.2's src/cube.coffee (MIT,
// "Copyright (c) 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), the face turns
// only. Pure: it reads nothing but its arguments. The generator, the checker and the kit's solvers share it.
//
// The facelet string (cube.txt) is Kociemba's: 54 letters, the faces in the order U, R, F, D, L, B, nine facelets
// each, read row by row as the face is seen from outside the cube with U up for R, F, L and B, F at the bottom of U's
// picture and F at the top of D's. Each letter names the face whose centre colour the facelet has, so the solved cube
// is UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB. The net, facelet numbers 1 to 9 a face:
//
//              U1 U2 U3
//              U4 U5 U6
//              U7 U8 U9
//    L1 L2 L3  F1 F2 F3  R1 R2 R3  B1 B2 B3
//    L4 L5 L6  F4 F5 F6  R4 R5 R6  B4 B5 B6
//    L7 L8 L9  F7 F8 F9  R7 R8 R9  B7 B8 B9
//              D1 D2 D3
//              D4 D5 D6
//              D7 D8 D9
//
// A move is a face letter (U, R, F, D, L or B) for a clockwise quarter turn of that face as seen looking at it, the
// letter and 2 for a half turn, or the letter and ' for a counter-clockwise quarter turn: the half-turn metric, each
// counting as one move. The centres never move.

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR, numbered so.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The six face turns as cubie permutations and orientation changes (cubejs's Cube.moves, U R F D L B). */
const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    return new Cube(this);
  }

  /** This cube times `m` (a BASIC turn or any cube), restricted to the corners. */
  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  /** This cube times `m`, restricted to the edges. */
  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  /** Applies move number `m` (face x 3 + power: power 0 a quarter turn, 1 a half, 2 a counter-quarter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  /** Applies a list of move numbers. */
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The facelet string (the header). */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  /** The cube a facelet string names (the header), or null when it names none a cube can be in. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

/** The name of move number m: U, U2, U', R, ... */
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string (moves separated by white space) as move numbers, or null when a token is no move. */
function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// Prototype: Kociemba two-phase, coordinates/tables after cubejs 1.3.2 (MIT, see NOTICE in kit baseline),
// search rewritten: per-endpoint phase-2 node cap, endpoint cache, optional move ordering.

const Cnk = (n, k) => { if (n < k) return 0; if (k > n / 2) k = n - k; let s = 1; for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; } return s; };
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotateLeft = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotateRight = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start, maxB = factorial(maxOur + 1), maxAll = corners ? 7 : 11, name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB, a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) { let k = b % (j + 1); b = (b / (j + 1)) | 0; while (k > 0) { rotateRight(our, 0, j); k--; } }
      let x = maxOur;
      if (fromEnd) { for (let j = 0; j <= maxAll; j++) { const c = Cnk(maxAll - j, x + 1); if (a - c >= 0) { perm[j] = our[maxOur - x]; a -= c; x--; } } }
      else { for (let j = maxAll; j >= 0; j--) { const c = Cnk(j, x + 1); if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; } } }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) { for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; } }
      else { for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; } }
      for (let j = maxOur; j >= 0; j--) { let k = 0; while (our[j] !== start + j) { rotateLeft(our, 0, j); k++; } b = (j + 1) * b + k; }
      return a * maxB + b;
    },
  };
}
const COORD = {
  twist: { set(cube, twist) { let p = 0; for (let i = 6; i >= 0; i--) { const o = twist % 3; twist = (twist / 3) | 0; cube.co[i] = o; p += o; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
           get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; } },
  flip: { set(cube, flip) { let p = 0; for (let i = 10; i >= 0; i--) { const o = flip % 2; flip = (flip / 2) | 0; cube.eo[i] = o; p += o; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
          get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; } },
  URFtoDLF: permutationIndex(true, 0, 5), URtoUL: permutationIndex(false, 0, 2), UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5), FRtoBR: permutationIndex(false, 8, 11, true),
};
const cornerParity = (cube) => { let s = 0; for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++; return s % 2; };

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24, N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [[1,0,1,1,0,1,1,0,1,1,0,1,1,0,1,1,0,1],[0,1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1,0]];
const MOVES2 = [0,1,2,4,7,9,10,11,13,16];
const IN_MOVES2 = new Uint8Array(18); for (const m of MOVES2) IN_MOVES2[m] = 1;
const NEXT1 = Array.from({length:7},(_,last)=>{const o=[];for(let f=0;f<6;f++)if(last===6||(f!==last&&f!==last-3))for(let p=0;p<3;p++)o.push(f*3+p);return Int8Array.from(o);});
const NEXT2 = Array.from({length:7},(_,last)=>Int8Array.from(MOVES2.filter(m=>last===6||(((m/3)|0)!==last&&((m/3)|0)!==last-3))));
const T = {};
function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18), cube = new Cube(), apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) { COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) { for (let k = 0; k < 3; k++) { cube[apply](BASIC[j]); table[i*18+j*3+k] = COORD[coord].get(cube); } cube[apply](BASIC[j]); } }
  return table;
}
// Specialized BFS for the four slice pruning tables (inline neighbour computation).
function slicePruning(kind) {
  // kind 0: sliceTwist, 1: sliceFlip, 2: sliceURFtoDLFParity, 3: sliceURtoDFParity
  const size = kind === 0 ? N_SLICE1*N_TWIST : kind === 1 ? N_SLICE1*N_FLIP : N_SLICE2*N_URFtoDLF*2;
  const table = new Uint8Array(size).fill(255); table[0] = 0;
  const queue = new Int32Array(size); let head = 0, tail = 0;
  queue[tail++] = 0;
  const frtobrT = T.FRtoBR;
  while (head < tail) {
    const levelEnd = tail, depth = table[queue[head]] + 1;
    while (head < levelEnd) {
      const i = queue[head++];
      if (kind === 0 || kind === 1) {
        const slice = i % N_SLICE1, coord = (i / N_SLICE1) | 0;
        const moveT = kind === 0 ? T.twist : T.flip, cb = coord*18, sb = slice*432;
        for (let m = 0; m < 18; m++) {
          const j = moveT[cb+m]*N_SLICE1 + ((frtobrT[sb+m]/24)|0);
          if (table[j] === 255) { table[j] = depth; queue[tail++] = j; }
        }
      } else {
        const parity = i % 2, slice = ((i/2)|0) % N_SLICE2, coord = (i/48)|0;
        const moveT = kind === 2 ? T.URFtoDLF : T.URtoDF, cb = coord*18, sb = slice*18;
        for (let k = 0; k < MOVES2.length; k++) { const m = MOVES2[k];
          const j = (moveT[cb+m]*N_SLICE2 + frtobrT[sb+m])*2 + PARITY_MOVE[parity][m];
          if (table[j] === 255) { table[j] = depth; queue[tail++] = j; }
        }
      }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true,'twist',N_TWIST); T.flip = moveTable(false,'flip',N_FLIP); T.FRtoBR = moveTable(false,'FRtoBR',N_FRtoBR);
  T.URFtoDLF = moveTable(true,'URFtoDLF',N_URFtoDLF); T.URtoDF = moveTable(false,'URtoDF',N_URtoDF);
  T.URtoUL = moveTable(false,'URtoUL',N_URtoUL); T.UBtoDF = moveTable(false,'UBtoDF',N_UBtoDF);
  T.merge = new Int32Array(336*336); const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
    COORD.URtoUL.set(a,x); COORD.UBtoDF.set(b,y); let v = 0;
    for (let i = 0; i < 8; i++) if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { v = -1; break; } b.ep[i] = a.ep[i]; }
    T.merge[x*336+y] = v === -1 ? -1 : COORD.URtoDF.get(b);
  }
  T.sliceTwist = slicePruning(0);
  T.sliceFlip = slicePruning(1);
  T.sliceURFtoDLFParity = slicePruning(2);
  T.sliceURtoDFParity = slicePruning(3);
  { // twist x flip joint pruning table
    const size = N_TWIST * N_FLIP, table = new Uint8Array(size).fill(255); table[0] = 0;
    const queue = new Int32Array(size); let head = 0, tail = 0;
    queue[tail++] = 0;
    while (head < tail) {
      const levelEnd = tail, depth = table[queue[head]] + 1;
      while (head < levelEnd) {
        const st = queue[head++], twist = (st / N_FLIP) | 0, flip = st % N_FLIP, tb = twist * 18, fb = flip * 18;
        for (let m = 0; m < 18; m++) { const ns = T.twist[tb+m] * N_FLIP + T.flip[fb+m];
          if (table[ns] === 255) { table[ns] = depth; queue[tail++] = ns; } }
      }
    }
    T.twistFlip = table;
  }
  T.ready = true;
}

// views
const NORM = {U:[0,1,0],R:[1,0,0],F:[0,0,1],D:[0,-1,0],L:[-1,0,0],B:[0,0,-1]};
function faceletCoord(face,r,c){switch(face){
  case 'U':return{p:[c-1,1,r-1],n:NORM.U}; case 'D':return{p:[c-1,-1,1-r],n:NORM.D};
  case 'R':return{p:[1,1-r,1-c],n:NORM.R}; case 'F':return{p:[c-1,1-r,1],n:NORM.F};
  case 'L':return{p:[-1,1-r,c-1],n:NORM.L}; case 'B':return{p:[1-c,1-r,-1],n:NORM.B};}}
const FACELETS=[], byKey=new Map(), key=(p,n)=>p.join(',')+'|'+n.join(',');
for(let fi=0;fi<6;fi++)for(let i=0;i<9;i++){const fc=faceletCoord(FACES[fi],(i/3)|0,i%3);FACELETS.push(fc);byKey.set(key(fc.p,fc.n),fi*9+i);}
const faceOfNormal=n=>FACES[Object.values(NORM).findIndex(v=>v.join()===n.join())];
const ROTATIONS=[];
for(const perm of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]])for(let s=0;s<8;s++){
  const sign=[(s&1)?-1:1,(s&2)?-1:1,(s&4)?-1:1];
  const inv=[0,1,2].reduce((a,i)=>a+[0,1,2].filter(j=>j>i&&perm[j]<perm[i]).length,0);
  if(((inv%2)?-1:1)*sign[0]*sign[1]*sign[2]!==1)continue;
  const M=v=>[sign[0]*v[perm[0]],sign[1]*v[perm[1]],sign[2]*v[perm[2]]];
  const Minv=v=>{const o=[0,0,0];for(let i=0;i<3;i++)o[perm[i]]=sign[i]*v[i];return o;};
  // faceMap[viewFaceIdx] = originalFaceIdx ; viewString builder
  const faceMap=[]; for(let f=0;f<6;f++) faceMap.push(FACES.indexOf(faceOfNormal(Minv(NORM[FACES[f]]))));
  ROTATIONS.push({M,Minv,faceMap});
}
function viewCube(cube, rot) {
  const s = cube.toFacelets(), out = new Array(54);
  for (let i = 0; i < 54; i++) { const {p,n} = FACELETS[i];
    const src = byKey.get(key(rot.Minv(p), rot.Minv(n)));
    out[i] = faceOfNormal(rot.M(NORM[s[src]])); }
  return Cube.fromFacelets(out.join(''));
}
function inverseCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}
const invertMoves = (ms) => ms.slice().reverse().map(m => ((m/3)|0)*3 + (m%3===1?1:(2-(m%3))));
// map view solution moves to original cube moves
const unmapMoves = (ms, rot) => ms.map(m => rot.faceMap[(m/3)|0]*3 + (m%3));

// One two-phase search on one cube view. Finds solutions with length < bestLen (bestLen=23 => any <=22).
// opts: budget (nodes), p2cap (phase2 nodes per phase1 endpoint), order1/order2 (move ordering by child dist),
//       d1extra (how far beyond d1min to enumerate phase1 depths; default large), cache (Map shared across calls for same view)
function solveView(cube, opts = {}) {
  initTables();
  const budget = opts.budget ?? Infinity, p2cap = opts.p2cap ?? Infinity;
  let bestLen = opts.bestLen ?? 23, best = null;
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube), frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0/24)|0, parity0 = cornerParity(cube), urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube), ubtodf0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(64);
  let spent = 0, stop = false, endpoints = 0, p2aborts = 0, p1nodes = 0, p2nodes = 0;
  const NEXT1L = NEXT1, NEXT2L = NEXT2;
  const cache = opts.cache ?? new Map();
  const flipT = T.flip, twistT = T.twist, frtobrT = T.FRtoBR, sliceFlipT = T.sliceFlip, sliceTwistT = T.sliceTwist, twistFlipT = T.twistFlip;
  const dist1 = (flip,twist,slice) => Math.max(T.sliceFlip[N_SLICE1*flip+slice], T.sliceTwist[N_SLICE1*twist+slice], T.twistFlip[twist*N_FLIP+flip]);
  const dist2 = (urtodf,urftodlf,frtobr,parity) => Math.max(T.sliceURtoDFParity[(N_SLICE2*urtodf+frtobr)*2+parity], T.sliceURFtoDLFParity[(N_SLICE2*urftodlf+frtobr)*2+parity]);
  let p2spent = 0, p2stop = false;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > budget) { stop = true; return false; }
    if (++p2spent > p2cap) { p2stop = true; return false; }
    if (togo === 0) return dist2(urtodf,urftodlf,frtobr,parity) === 0;
    if (dist2(urtodf,urftodlf,frtobr,parity) > togo) return false;
    const next = NEXT2L[last];
    if (opts.order2) {
      const scored = [];
      for (let k = 0; k < next.length; k++) { const m = next[k];
        scored.push([dist2(T.URtoDF[urtodf*18+m], T.URFtoDLF[urftodlf*18+m], T.FRtoBR[frtobr*18+m], PARITY_MOVE[parity][m]), m]); }
      scored.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
      for (const [,m] of scored) { path[depth] = m;
        if (phase2(depth+1, togo-1, T.URtoDF[urtodf*18+m], T.URFtoDLF[urftodlf*18+m], T.FRtoBR[frtobr*18+m], PARITY_MOVE[parity][m], (m/3)|0)) return true;
        if (stop || p2stop) return false; }
      return false;
    }
    for (let k = 0; k < next.length; k++) { const m = next[k]; path[depth] = m;
      if (phase2(depth+1, togo-1, T.URtoDF[urtodf*18+m], T.URFtoDLF[urftodlf*18+m], T.FRtoBR[frtobr*18+m], PARITY_MOVE[parity][m], (m/3)|0)) return true;
      if (stop || p2stop) return false; }
    return false;
  }
  function startPhase2(d1) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0, urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) { const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf*18+m]; frtobr = T.FRtoBR[frtobr*18+m]; parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul*18+m]; ubtodf = T.UBtoDF[ubtodf*18+m]; }
    const urtodf = T.merge[urtoul*336+ubtodf];
    const last = d1 === 0 ? 6 : (path[d1-1]/3)|0;
    const d2min = dist2(urtodf,urftodlf,frtobr,parity);
    if (d1 + d2min >= bestLen) return;
    const ckey = (((urtodf*20160+urftodlf)*24+frtobr)*2+parity)*7+last;
    const seen = cache.get(ckey);
    if (seen !== undefined && seen <= d1) return;
    cache.set(ckey, d1);
    endpoints++;
    p2spent = 0; p2stop = false;
    if (opts.p2bounded) {
      let foundDepth = -1;
      const p2b = (depth, togo, urtodf, urftodlf, frtobr, parity, last) => {
        p2nodes++;
        if (++spent > budget) { stop = true; return false; }
        if (++p2spent > p2cap) { p2stop = true; return false; }
        const d = dist2(urtodf,urftodlf,frtobr,parity);
        if (d === 0) { foundDepth = depth; return true; }
        if (d > togo || togo === 0) return false;
        const next = NEXT2L[last];
        const scored = [];
        for (let k = 0; k < next.length; k++) { const m = next[k];
          scored.push([dist2(T.URtoDF[urtodf*18+m], T.URFtoDLF[urftodlf*18+m], T.FRtoBR[frtobr*18+m], PARITY_MOVE[parity][m]), m]); }
        scored.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
        for (const [,m] of scored) { path[depth] = m;
          if (p2b(depth+1, togo-1, T.URtoDF[urtodf*18+m], T.URFtoDLF[urftodlf*18+m], T.FRtoBR[frtobr*18+m], PARITY_MOVE[parity][m], (m/3)|0)) return true;
          if (stop || p2stop) return false; }
        return false;
      };
      if (p2b(d1, bestLen - d1 - 1, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, foundDepth)); bestLen = foundDepth;
        if (opts.first) stop = true;
      } else if (p2stop) p2aborts++;
      return;
    }
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1+d2)); bestLen = d1 + d2;
        if (opts.first) stop = true;
        return;
      }
      if (stop) return;
      if (p2stop) { p2aborts++; return; }
    }
  }
  function phase1(depth, togo, flip, twist, slice, last) {
    if ((++spent & 1023) === 0 && spent > budget) { stop = true; return; }
    let d = sliceFlipT[495*flip+slice];
    const e1 = sliceTwistT[495*twist+slice]; if (e1 > d) d = e1;
    const e2 = twistFlipT[twist*2048+flip]; if (e2 > d) d = e2;
    if (d > togo) return;
    if (togo === 0) { if (d === 0 && (depth === 0 || !IN_MOVES2[path[depth-1]])) startPhase2(depth); return; }
    const next = NEXT1L[last], fb = flip*18, tb = twist*18, sb = slice*432;
    for (let k = 0; k < next.length; k++) { const m = next[k]; path[depth] = m;
      phase1(depth+1, togo-1, flipT[fb+m], twistT[tb+m], (frtobrT[sb+m]/24)|0, (m/3)|0);
      if (stop) return; }
  }
  const d1min = dist1(flip0, twist0, slice0);
  const d1max = Math.min(12, d1min + (opts.d1extra ?? 12));
  for (let d1 = d1min; d1 <= d1max && d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, budget), endpoints, p2aborts, p1nodes, p2nodes, exhausted: !stop };
}


// ---- driver: 12 views per cube, deterministic node budget per view ----
const AXES = (() => {
  const axes = [], seen = new Set();
  for (const r of ROTATIONS) { const u = r.faceMap[0]; if (seen.has(u)) continue; seen.add(u); axes.push(r); }
  return axes;
})();
function solveCube(cube) {
  let best = null, bestLen = 23;
  for (const rot of AXES) for (const inv of [false, true]) {
    const view = viewCube(inv ? inverseCube(cube) : cube, rot);
    const res = solveView(view, { budget: 2500000, p2cap: 1000, bestLen, p2bounded: true });
    if (res.moves && res.moves.length < bestLen) {
      let m = unmapMoves(res.moves, rot);
      if (inv) m = invertMoves(m);
      best = m; bestLen = m.length;
    }
  }
  if (!best) best = solveView(cube, { budget: 60000000, first: true, bestLen: 23 }).moves ?? [];
  return best;
}
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  let moves = [];
  if (cube !== null && !cube.isSolved()) {
    moves = solveCube(cube);
    if (!cube.clone().apply(moves).isSolved()) moves = [];
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
