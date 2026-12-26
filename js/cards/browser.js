// @__NO_SIDE_EFFECTS__
function ms(e) {
  const t = /* @__PURE__ */ Object.create(null);
  for (const n of e.split(",")) t[n] = 1;
  return (n) => n in t;
}
const z = {}, pt = [], Ue = () => {
}, wr = () => !1, Tn = (e) => e.charCodeAt(0) === 111 && e.charCodeAt(1) === 110 && // uppercase letter
(e.charCodeAt(2) > 122 || e.charCodeAt(2) < 97), En = (e) => e.startsWith("onUpdate:"), le = Object.assign, bs = (e, t) => {
  const n = e.indexOf(t);
  n > -1 && e.splice(n, 1);
}, Ki = Object.prototype.hasOwnProperty, q = (e, t) => Ki.call(e, t), I = Array.isArray, rt = (e) => Et(e) === "[object Map]", vt = (e) => Et(e) === "[object Set]", Ns = (e) => Et(e) === "[object Date]", V = (e) => typeof e == "function", te = (e) => typeof e == "string", Ee = (e) => typeof e == "symbol", G = (e) => e !== null && typeof e == "object", Sr = (e) => (G(e) || V(e)) && V(e.then) && V(e.catch), Cr = Object.prototype.toString, Et = (e) => Cr.call(e), ki = (e) => Et(e).slice(8, -1), Tr = (e) => Et(e) === "[object Object]", On = (e) => te(e) && e !== "NaN" && e[0] !== "-" && "" + parseInt(e, 10) === e, jt = /* @__PURE__ */ ms(
  // the leading comma is intentional so empty string "" is also included
  ",key,ref,ref_for,ref_key,onVnodeBeforeMount,onVnodeMounted,onVnodeBeforeUpdate,onVnodeUpdated,onVnodeBeforeUnmount,onVnodeUnmounted"
), Ui = 1e4, An = (e) => {
  let t = /* @__PURE__ */ Object.create(null), n = 0;
  return ((s) => {
    const r = t[s];
    return r !== void 0 ? r : (++n > Ui && (t = /* @__PURE__ */ Object.create(null), n = 1), t[s] = e(s));
  });
}, Bi = /-\w/g, Te = /* @__PURE__ */ An((e) => e.replace(Bi, (t) => t.slice(1).toUpperCase())), Wi = /\B([A-Z])/g, Qe = /* @__PURE__ */ An(
  (e) => e.replace(Wi, "-$1").toLowerCase()
), Er = /* @__PURE__ */ An((e) => e.charAt(0).toUpperCase() + e.slice(1)), kn = /* @__PURE__ */ An((e) => e ? `on${Er(e)}` : ""), ae = (e, t) => !Object.is(e, t), an = (e, ...t) => {
  for (let n = 0; n < e.length; n++)
    e[n](...t);
}, Or = (e, t, n, s = !1) => {
  Object.defineProperty(e, t, {
    configurable: !0,
    enumerable: !1,
    writable: s,
    value: n
  });
}, Xt = (e) => {
  const t = parseFloat(e);
  return isNaN(t) ? e : t;
};
let Ks;
const Mn = () => Ks || (Ks = typeof globalThis < "u" ? globalThis : typeof self < "u" ? self : typeof window < "u" ? window : typeof global < "u" ? global : {});
function vs(e) {
  if (I(e)) {
    const t = {};
    for (let n = 0; n < e.length; n++) {
      const s = e[n], r = te(s) ? Gi(s) : vs(s);
      if (r)
        for (const i in r)
          t[i] = r[i];
    }
    return t;
  } else if (te(e) || G(e))
    return e;
}
const qi = /;(?![^(]*\))/g, zi = /:([^]+)/, Ji = /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|\\[^]|\/\*[^]*?\*\//g;
function Gi(e) {
  const t = {};
  return e.replace(Ji, (n) => n.startsWith("/*") ? "" : n).split(qi).forEach((n) => {
    if (n) {
      const s = n.split(zi);
      s.length > 1 && (t[s[0].trim()] = s[1].trim());
    }
  }), t;
}
function Zt(e) {
  let t = "";
  if (te(e))
    t = e;
  else if (I(e))
    for (let n = 0; n < e.length; n++) {
      const s = Zt(e[n]);
      s && (t += s + " ");
    }
  else if (G(e))
    for (const n in e)
      e[n] && (t += n + " ");
  return t.trim();
}
const Yi = "itemscope,allowfullscreen,disablepictureinpicture,disableremoteplayback,formnovalidate,ismap,nomodule,novalidate,playsinline,readonly", Xi = /* @__PURE__ */ ms(Yi);
function Ar(e) {
  return !!e || e === "";
}
function Zi(e, t, n) {
  if (e.length !== t.length) return !1;
  let s = !0;
  for (let r = 0; s && r < e.length; r++)
    s = it(e[r], t[r], n);
  return s;
}
function ks(e, t, n) {
  if (e.size !== t.size) return !1;
  const s = Array.from(t), r = new Uint8Array(s.length);
  for (const i of e) {
    let o = -1;
    for (let l = 0; l < s.length; l++)
      if (!r[l] && it(i, s[l], n)) {
        o = l;
        break;
      }
    if (o < 0) return !1;
    r[o] = 1;
  }
  return !0;
}
function Qi(e, t, n) {
  let s = rt(e), r = rt(t);
  if (s || r || (s = vt(e), r = vt(t), s || r))
    return s && r ? ks(e, t, n) : !1;
  const i = Object.keys(e).length, o = Object.keys(t).length;
  if (i !== o)
    return !1;
  for (const l in e) {
    const c = q(e, l), a = q(t, l);
    if (c && !a || !c && a || !it(e[l], t[l], n))
      return !1;
  }
  return Bs(e) === Bs(t);
}
function Us(e, t, n, s) {
  n || (n = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Map()]);
  const [r, i] = n;
  if (r.has(e) || i.has(t))
    return r.get(e) === t && i.get(t) === e;
  r.set(e, t), i.set(t, e);
  const o = s(e, t, n);
  return r.delete(e), i.delete(t), o;
}
function it(e, t, n) {
  if (e === t) return !0;
  let s = Ns(e), r = Ns(t);
  return s || r ? s && r ? e.getTime() === t.getTime() : !1 : (s = Ee(e), r = Ee(t), s || r ? e === t : (s = I(e), r = I(t), s || r ? s && r ? Us(e, t, n, Zi) : !1 : (s = G(e), r = G(t), s || r ? !s || !r ? !1 : Us(e, t, n, Qi) : String(e) === String(t))));
}
function eo(e, t) {
  return e.findIndex((n) => it(n, t));
}
function Bs(e) {
  return Object.getPrototypeOf(e) === null && e[Symbol.toPrimitive] == null && typeof e.toString != "function" && typeof e.valueOf != "function" ? Et(e) : String(e);
}
const Mr = (e) => !!(e && e.__v_isRef === !0), ie = (e) => te(e) ? e : e == null ? "" : I(e) || G(e) && (e.toString === Cr || !V(e.toString)) ? Mr(e) ? ie(e.value) : JSON.stringify(e, Pr, 2) : String(e), Pr = (e, t) => Mr(t) ? Pr(e, t.value) : rt(t) ? {
  [`Map(${t.size})`]: [...t.entries()].reduce(
    (n, [s, r], i) => (n[Un(s, i) + " =>"] = r, n),
    {}
  )
} : vt(t) ? {
  [`Set(${t.size})`]: [...t.values()].map((n) => Un(n))
} : Ee(t) ? Un(t) : G(t) && !I(t) && !Tr(t) ? String(t) : t, Un = (e, t = "") => {
  var n;
  return (
    // Symbol.description in es2019+ so we need to cast here to pass
    // the lib: es2016 check
    Ee(e) ? `Symbol(${(n = e.description) != null ? n : t})` : e
  );
};
let oe;
class ys {
  // TODO isolatedDeclarations "__v_skip"
  constructor(t = !1) {
    this.detached = t, this._active = !0, this._on = 0, this.effects = [], this.cleanups = [], this._isPaused = !1, this._warnOnRun = !0, this.__v_skip = !0, !t && oe && (oe.active ? (this.parent = oe, this.index = (oe.scopes || (oe.scopes = [])).push(
      this
    ) - 1) : (this._active = !1, this._warnOnRun = !1));
  }
  get active() {
    return this._active;
  }
  pause() {
    if (this._active) {
      this._isPaused = !0;
      let t, n;
      if (this.scopes) {
        const s = this.scopes.slice();
        for (t = 0, n = s.length; t < n; t++)
          s[t].pause();
      }
      for (t = 0, n = this.effects.length; t < n; t++)
        this.effects[t].pause();
    }
  }
  /**
   * Resumes the effect scope, including all child scopes and effects.
   */
  resume() {
    if (this._active && this._isPaused) {
      this._isPaused = !1;
      let t, n;
      if (this.scopes) {
        const r = this.scopes.slice();
        for (t = 0, n = r.length; t < n; t++)
          r[t].resume();
      }
      const s = this.effects.slice();
      for (t = 0, n = s.length; t < n; t++)
        s[t].resume();
    }
  }
  run(t) {
    if (this._active) {
      const n = oe;
      try {
        return oe = this, t();
      } finally {
        oe = n;
      }
    }
  }
  /**
   * This should only be called on non-detached scopes
   * @internal
   */
  on() {
    ++this._on === 1 && (this.prevScope = oe, oe = this);
  }
  /**
   * This should only be called on non-detached scopes
   * @internal
   */
  off() {
    if (this._on > 0 && --this._on === 0) {
      if (oe === this)
        oe = this.prevScope;
      else {
        let t = oe;
        for (; t; ) {
          if (t.prevScope === this) {
            t.prevScope = this.prevScope;
            break;
          }
          t = t.prevScope;
        }
      }
      this.prevScope = void 0;
    }
  }
  stop(t) {
    if (this._active) {
      this._active = !1;
      let n, s;
      for (n = 0, s = this.effects.length; n < s; n++)
        this.effects[n].stop();
      for (this.effects.length = 0, n = 0, s = this.cleanups.length; n < s; n++)
        this.cleanups[n]();
      if (this.cleanups.length = 0, this.scopes) {
        const r = this.scopes.slice();
        for (n = 0, s = r.length; n < s; n++)
          r[n].stop(!0);
        this.scopes.length = 0;
      }
      if (!this.detached && this.parent && !t) {
        const r = this.parent.scopes.pop();
        r && r !== this && (this.parent.scopes[this.index] = r, r.index = this.index);
      }
      this.parent = void 0;
    }
  }
}
function Ir(e) {
  return new ys(e);
}
function _s() {
  return oe;
}
function Rr(e, t = !1) {
  oe && (oe.active ? oe.cleanups.push(e) : e());
}
let Z;
const Bn = /* @__PURE__ */ new WeakSet();
class Fr {
  constructor(t) {
    this.fn = t, this.deps = void 0, this.depsTail = void 0, this.flags = 5, this.next = void 0, this.cleanup = void 0, this.scheduler = void 0, oe && (oe.active ? oe.effects.push(this) : this.flags &= -2);
  }
  pause() {
    this.flags |= 64;
  }
  resume() {
    this.flags & 64 && (this.flags &= -65, Bn.has(this) && (Bn.delete(this), this.trigger()));
  }
  /**
   * @internal
   */
  notify() {
    this.flags & 2 && !(this.flags & 32) || this.flags & 8 || jr(this);
  }
  run() {
    if (!(this.flags & 1))
      return this.fn();
    this.flags |= 2, Ws(this), Dr(this);
    const t = Z, n = Pe;
    Z = this, Pe = !0;
    try {
      return this.fn();
    } finally {
      Vr(this), Z = t, Pe = n, this.flags &= -3;
    }
  }
  stop() {
    if (this.flags & 1) {
      for (let t = this.deps; t; t = t.nextDep)
        Ss(t);
      this.deps = this.depsTail = void 0, Ws(this), this.onStop && this.onStop(), this.flags &= -2;
    }
  }
  trigger() {
    this.flags & 64 ? Bn.add(this) : this.scheduler ? this.scheduler() : this.runIfDirty();
  }
  /**
   * @internal
   */
  runIfDirty() {
    ns(this) && this.run();
  }
  get dirty() {
    return ns(this);
  }
}
let $r = 0, Dt, Vt;
function jr(e, t = !1) {
  if (e.flags |= 8, t) {
    e.next = Vt, Vt = e;
    return;
  }
  e.next = Dt, Dt = e;
}
function xs() {
  $r++;
}
function ws() {
  if (--$r > 0)
    return;
  if (Vt) {
    let t = Vt;
    for (Vt = void 0; t; ) {
      const n = t.next;
      t.next = void 0, t.flags &= -9, t = n;
    }
  }
  let e;
  for (; Dt; ) {
    let t = Dt;
    for (Dt = void 0; t; ) {
      const n = t.next;
      if (t.next = void 0, t.flags &= -9, t.flags & 1)
        try {
          t.trigger();
        } catch (s) {
          e || (e = s);
        }
      t = n;
    }
  }
  if (e) throw e;
}
function Dr(e) {
  for (let t = e.deps; t; t = t.nextDep)
    t.version = -1, t.prevActiveLink = t.dep.activeLink, t.dep.activeLink = t;
}
function Vr(e) {
  let t, n = e.depsTail, s = n;
  for (; s; ) {
    const r = s.prevDep;
    s.version === -1 ? (s === n && (n = r), Ss(s), to(s)) : t = s, s.dep.activeLink = s.prevActiveLink, s.prevActiveLink = void 0, s = r;
  }
  e.deps = t, e.depsTail = n;
}
function ns(e) {
  for (let t = e.deps; t; t = t.nextDep)
    if (t.dep.version !== t.version || t.dep.computed && (Lr(t.dep.computed) || t.dep.version !== t.version))
      return !0;
  return !!e._dirty;
}
function Lr(e) {
  if (e.flags & 4 && !(e.flags & 16) || (e.flags &= -17, e.globalVersion === Wt) || (e.globalVersion = Wt, !e.isSSR && e.flags & 128 && (!e.deps && !e._dirty || !ns(e))))
    return;
  e.flags |= 2;
  const t = e.dep, n = Z, s = Pe;
  Z = e, Pe = !0;
  try {
    Dr(e);
    const r = e.fn(e._value);
    (t.version === 0 || ae(r, e._value)) && (e.flags |= 128, e._value = r, t.version++);
  } catch (r) {
    throw t.version++, r;
  } finally {
    Z = n, Pe = s, Vr(e), e.flags &= -3;
  }
}
function Ss(e, t = !1) {
  const { dep: n, prevSub: s, nextSub: r } = e;
  if (s && (s.nextSub = r, e.prevSub = void 0), r && (r.prevSub = s, e.nextSub = void 0), n.subs === e && (n.subs = s, !s && n.computed)) {
    n.computed.flags &= -5;
    for (let i = n.computed.deps; i; i = i.nextDep)
      Ss(i, !0);
  }
  !t && !--n.sc && n.map && n.map.delete(n.key);
}
function to(e) {
  const { prevDep: t, nextDep: n } = e;
  t && (t.nextDep = n, e.prevDep = void 0), n && (n.prevDep = t, e.nextDep = void 0);
}
let Pe = !0;
const Hr = [];
function Be() {
  Hr.push(Pe), Pe = !1;
}
function We() {
  const e = Hr.pop();
  Pe = e === void 0 ? !0 : e;
}
function Ws(e) {
  const { cleanup: t } = e;
  if (e.cleanup = void 0, t) {
    const n = Z;
    Z = void 0;
    try {
      t();
    } finally {
      Z = n;
    }
  }
}
let Wt = 0;
class no {
  constructor(t, n) {
    this.sub = t, this.dep = n, this.version = n.version, this.nextDep = this.prevDep = this.nextSub = this.prevSub = this.prevActiveLink = void 0;
  }
}
class Pn {
  // TODO isolatedDeclarations "__v_skip"
  constructor(t) {
    this.computed = t, this.version = 0, this.activeLink = void 0, this.subs = void 0, this.map = void 0, this.key = void 0, this.sc = 0, this.__v_skip = !0;
  }
  track(t) {
    if (!Z || !Pe || Z === this.computed)
      return;
    let n = this.activeLink;
    if (n === void 0 || n.sub !== Z)
      n = this.activeLink = new no(Z, this), Z.deps ? (n.prevDep = Z.depsTail, Z.depsTail.nextDep = n, Z.depsTail = n) : Z.deps = Z.depsTail = n, Nr(n);
    else if (n.version === -1 && (n.version = this.version, n.nextDep)) {
      const s = n.nextDep;
      s.prevDep = n.prevDep, n.prevDep && (n.prevDep.nextDep = s), n.prevDep = Z.depsTail, n.nextDep = void 0, Z.depsTail.nextDep = n, Z.depsTail = n, Z.deps === n && (Z.deps = s);
    }
    return n;
  }
  trigger(t) {
    this.version++, Wt++, this.notify(t);
  }
  notify(t) {
    xs();
    try {
      for (let n = this.subs; n; n = n.prevSub)
        n.sub.notify() && n.sub.dep.notify();
    } finally {
      ws();
    }
  }
}
function Nr(e) {
  if (e.dep.sc++, e.sub.flags & 4) {
    const t = e.dep.computed;
    if (t && !e.dep.subs) {
      t.flags |= 20;
      for (let s = t.deps; s; s = s.nextDep)
        Nr(s);
    }
    const n = e.dep.subs;
    n !== e && (e.prevSub = n, n && (n.nextSub = e)), e.dep.subs = e;
  }
}
const hn = /* @__PURE__ */ new WeakMap(), gt = /* @__PURE__ */ Symbol(
  ""
), ss = /* @__PURE__ */ Symbol(
  ""
), Ct = /* @__PURE__ */ Symbol(
  ""
);
function de(e, t, n) {
  if (Pe && Z) {
    let s = hn.get(e);
    s || hn.set(e, s = /* @__PURE__ */ new Map());
    let r = s.get(n);
    r || (s.set(n, r = new Pn()), r.map = s, r.key = n), r.track();
  }
}
function Xe(e, t, n, s, r, i) {
  const o = hn.get(e);
  if (!o) {
    Wt++;
    return;
  }
  const l = (c) => {
    c && c.trigger();
  };
  if (xs(), t === "clear")
    o.forEach(l);
  else {
    const c = I(e), a = c && On(n);
    if (c && n === "length") {
      const u = Number(s);
      o.forEach((p, y) => {
        (y === "length" || y === Ct || !Ee(y) && y >= u) && l(p);
      });
    } else
      switch ((n !== void 0 || o.has(void 0)) && l(o.get(n)), a && l(o.get(Ct)), t) {
        case "add":
          c ? a && l(o.get("length")) : (l(o.get(gt)), rt(e) && l(o.get(ss)));
          break;
        case "delete":
          c || (l(o.get(gt)), rt(e) && l(o.get(ss)));
          break;
        case "set":
          rt(e) && l(o.get(gt));
          break;
      }
  }
  ws();
}
function so(e, t) {
  const n = hn.get(e);
  return n && n.get(t);
}
function yt(e) {
  const t = /* @__PURE__ */ B(e);
  return t === e || (de(t, "iterate", Ct), /* @__PURE__ */ ye(e)) ? t : /* @__PURE__ */ Re(e) ? /* @__PURE__ */ Ie(e) ? t.map((n) => ot(we(n))) : t.map(ot) : t.map(we);
}
function In(e) {
  return de(e = /* @__PURE__ */ B(e), "iterate", Ct), e;
}
const ro = (e) => ot(we(e));
function Ge(e) {
  return /* @__PURE__ */ Re(e) ? /* @__PURE__ */ Ie(e) ? ro : ot : we;
}
const io = {
  __proto__: null,
  [Symbol.iterator]() {
    return Wn(this, Symbol.iterator, Ge(this));
  },
  concat(...e) {
    return yt(this).concat(
      ...e.map((t) => I(t) ? yt(t) : t)
    );
  },
  entries() {
    const e = Ge(this);
    return Wn(this, "entries", (t) => (t[1] = e(t[1]), t));
  },
  every(e, t) {
    return ze(this, "every", e, t, void 0, arguments);
  },
  filter(e, t) {
    return ze(
      this,
      "filter",
      e,
      t,
      (n) => n.map(Ge(this)),
      arguments
    );
  },
  find(e, t) {
    return ze(
      this,
      "find",
      e,
      t,
      // only the found item is wrapped, so read the flags only then
      (n) => Ge(this)(n),
      arguments
    );
  },
  findIndex(e, t) {
    return ze(this, "findIndex", e, t, void 0, arguments);
  },
  findLast(e, t) {
    return ze(
      this,
      "findLast",
      e,
      t,
      // only the found item is wrapped, so read the flags only then
      (n) => Ge(this)(n),
      arguments
    );
  },
  findLastIndex(e, t) {
    return ze(this, "findLastIndex", e, t, void 0, arguments);
  },
  // flat, flatMap could benefit from ARRAY_ITERATE but are not straight-forward to implement
  forEach(e, t) {
    return ze(this, "forEach", e, t, void 0, arguments);
  },
  includes(...e) {
    return qn(this, "includes", e);
  },
  indexOf(...e) {
    return qn(this, "indexOf", e);
  },
  join(e) {
    return yt(this).join(e);
  },
  // keys() iterator only reads `length`, no optimization required
  lastIndexOf(...e) {
    return qn(this, "lastIndexOf", e);
  },
  map(e, t) {
    return ze(this, "map", e, t, void 0, arguments);
  },
  pop() {
    return Pt(this, "pop");
  },
  push(...e) {
    return Pt(this, "push", e);
  },
  reduce(e, ...t) {
    return zs(this, "reduce", e, t);
  },
  reduceRight(e, ...t) {
    return zs(this, "reduceRight", e, t);
  },
  shift() {
    return Pt(this, "shift");
  },
  // slice could use ARRAY_ITERATE but also seems to beg for range tracking
  some(e, t) {
    return ze(this, "some", e, t, void 0, arguments);
  },
  splice(...e) {
    return Pt(this, "splice", e);
  },
  toReversed() {
    return yt(this).toReversed();
  },
  toSorted(e) {
    return yt(this).toSorted(e);
  },
  toSpliced(...e) {
    return yt(this).toSpliced(...e);
  },
  unshift(...e) {
    return Pt(this, "unshift", e);
  },
  values() {
    return Wn(this, "values", Ge(this));
  }
};
function Wn(e, t, n) {
  const s = In(e), r = s[t], i = r.call(s);
  if (s !== e && !/* @__PURE__ */ ye(e)) {
    if (i[Symbol.toStringTag] === "Array Iterator") {
      const o = Object.create(Object.getPrototypeOf(i));
      return o.next = () => qs(i.next(), n), r !== Kr[t] && Object.defineProperties(o, {
        return: {
          get() {
            const l = i.return;
            return typeof l == "function" ? l.bind(i) : l;
          }
        },
        throw: {
          get() {
            const l = i.throw;
            return typeof l == "function" ? l.bind(i) : l;
          }
        }
      }), o;
    }
    i._next = i.next, i.next = () => qs(i._next(), n);
  }
  return i;
}
function qs(e, t) {
  return e.done || (e.value = t(e.value)), e;
}
const Kr = Array.prototype;
function ze(e, t, n, s, r, i) {
  const o = In(e), l = o !== e && !/* @__PURE__ */ ye(e), c = o[t];
  if (c !== Kr[t]) {
    const p = c.apply(e, i);
    return l ? we(p) : p;
  }
  let a = n;
  if (o !== e)
    if (l) {
      const p = Ge(e);
      a = function(y, C) {
        return n.call(this, p(y), C, e);
      };
    } else n.length > 2 && (a = function(p, y) {
      return n.call(this, p, y, e);
    });
  const u = c.call(o, a, s);
  return l && r ? r(u) : u;
}
function zs(e, t, n, s) {
  const r = In(e), i = r !== e && !/* @__PURE__ */ ye(e);
  let o = n, l = !1;
  if (r !== e)
    if (i) {
      const a = Ge(e);
      l = s.length === 0, o = function(u, p, y) {
        return l && (l = !1, u = a(u)), n.call(this, u, a(p), y, e);
      };
    } else n.length > 3 && (o = function(a, u, p) {
      return n.call(this, a, u, p, e);
    });
  const c = r[t](o, ...s);
  return l ? Ge(e)(c) : c;
}
function qn(e, t, n) {
  const s = /* @__PURE__ */ B(e);
  de(s, "iterate", Ct);
  const r = s[t](...n);
  return (r === -1 || r === !1) && /* @__PURE__ */ Fn(n[0]) ? (n[0] = /* @__PURE__ */ B(n[0]), s[t](...n)) : r;
}
function Pt(e, t, n = []) {
  Be(), xs();
  const s = (/* @__PURE__ */ B(e))[t].apply(e, n);
  return ws(), We(), s;
}
const oo = /* @__PURE__ */ ms("__proto__,__v_isRef,__isVue"), kr = /* @__PURE__ */ new Set(
  /* @__PURE__ */ Object.getOwnPropertyNames(Symbol).filter((e) => e !== "arguments" && e !== "caller").map((e) => Symbol[e]).filter(Ee)
);
function lo(e) {
  Ee(e) || (e = String(e));
  const t = /* @__PURE__ */ B(this);
  return de(t, "has", e), t.hasOwnProperty(e);
}
class Ur {
  constructor(t = !1, n = !1) {
    this._isReadonly = t, this._isShallow = n;
  }
  get(t, n, s) {
    if (n === "__v_skip") return t.__v_skip;
    const r = this._isReadonly, i = this._isShallow;
    if (n === "__v_isReactive")
      return !r;
    if (n === "__v_isReadonly")
      return r;
    if (n === "__v_isShallow")
      return i;
    if (n === "__v_raw")
      return s === (r ? i ? vo : zr : i ? qr : Wr).get(t) || // receiver is not the reactive proxy, but has the same prototype
      // this means the receiver is a user proxy of the reactive proxy
      Object.getPrototypeOf(t) === Object.getPrototypeOf(s) ? t : void 0;
    const o = I(t);
    if (!r) {
      let c;
      if (o && (c = io[n]))
        return c;
      if (n === "hasOwnProperty")
        return lo;
    }
    const l = Reflect.get(
      t,
      n,
      // if this is a proxy wrapping a ref, return methods using the raw ref
      // as receiver so that we don't have to call `toRaw` on the ref in all
      // its class methods
      /* @__PURE__ */ ee(t) ? t : s
    );
    if ((Ee(n) ? kr.has(n) : oo(n)) || (r || de(t, "get", n), i))
      return l;
    if (/* @__PURE__ */ ee(l)) {
      const c = o && On(n) ? l : l.value;
      return r && G(c) ? /* @__PURE__ */ is(c) : c;
    }
    return G(l) ? r ? /* @__PURE__ */ is(l) : /* @__PURE__ */ Rn(l) : l;
  }
}
class Br extends Ur {
  constructor(t = !1) {
    super(!1, t);
  }
  set(t, n, s, r) {
    let i = t[n];
    const o = I(t) && On(n);
    if (!this._isShallow) {
      const a = /* @__PURE__ */ Re(i);
      if (!/* @__PURE__ */ ye(s) && !/* @__PURE__ */ Re(s) && (i = /* @__PURE__ */ B(i), s = /* @__PURE__ */ B(s)), !o && /* @__PURE__ */ ee(i) && !/* @__PURE__ */ ee(s))
        return a || (i.value = s), !0;
    }
    const l = o ? Number(n) < t.length : q(t, n), c = Reflect.set(
      t,
      n,
      s,
      /* @__PURE__ */ ee(t) ? t : r
    );
    return t === /* @__PURE__ */ B(r) && c && (l ? ae(s, i) && Xe(t, "set", n, s) : Xe(t, "add", n, s)), c;
  }
  deleteProperty(t, n) {
    const s = q(t, n);
    t[n];
    const r = Reflect.deleteProperty(t, n);
    return r && s && Xe(t, "delete", n, void 0), r;
  }
  has(t, n) {
    const s = Reflect.has(t, n);
    return (!Ee(n) || !kr.has(n)) && de(t, "has", n), s;
  }
  ownKeys(t) {
    return de(
      t,
      "iterate",
      I(t) ? "length" : gt
    ), Reflect.ownKeys(t);
  }
}
class co extends Ur {
  constructor(t = !1) {
    super(!0, t);
  }
  set(t, n) {
    return !0;
  }
  deleteProperty(t, n) {
    return !0;
  }
}
const fo = /* @__PURE__ */ new Br(), uo = /* @__PURE__ */ new co(), ao = /* @__PURE__ */ new Br(!0);
const rs = (e) => e, rn = (e) => Reflect.getPrototypeOf(e);
function po(e, t, n) {
  return function(...s) {
    const r = this.__v_raw, i = /* @__PURE__ */ B(r), o = rt(i), l = e === "entries" || e === Symbol.iterator && o, c = e === "keys" && o, a = r[e](...s), u = n ? rs : t ? ot : we;
    return !t && de(
      i,
      "iterate",
      c ? ss : gt
    ), le(
      // inheriting all iterator properties
      Object.create(a),
      {
        // iterator protocol
        next() {
          const { value: p, done: y } = a.next();
          return y ? { value: p, done: y } : {
            value: l ? [u(p[0]), u(p[1])] : u(p),
            done: y
          };
        }
      }
    );
  };
}
function on(e) {
  return function(...t) {
    return e === "delete" ? !1 : e === "clear" ? void 0 : this;
  };
}
function ho(e, t) {
  const n = {
    get(r) {
      const i = this.__v_raw, o = /* @__PURE__ */ B(i), l = /* @__PURE__ */ B(r);
      e || (ae(r, l) && de(o, "get", r), de(o, "get", l));
      const { has: c } = rn(o), a = t ? rs : e ? ot : we;
      if (c.call(o, r))
        return a(i.get(r));
      if (c.call(o, l))
        return a(i.get(l));
      i !== o && i.get(r);
    },
    get size() {
      const r = this.__v_raw;
      return !e && de(/* @__PURE__ */ B(r), "iterate", gt), r.size;
    },
    has(r) {
      const i = this.__v_raw, o = /* @__PURE__ */ B(i), l = /* @__PURE__ */ B(r);
      return e || (ae(r, l) && de(o, "has", r), de(o, "has", l)), r === l ? i.has(r) : i.has(r) || i.has(l);
    },
    forEach(r, i) {
      const o = this, l = o.__v_raw, c = /* @__PURE__ */ B(l), a = t ? rs : e ? ot : we;
      return !e && de(c, "iterate", gt), l.forEach((u, p) => r.call(i, a(u), a(p), o));
    }
  };
  return le(
    n,
    e ? {
      add: on("add"),
      set: on("set"),
      delete: on("delete"),
      clear: on("clear")
    } : {
      add(r) {
        const i = /* @__PURE__ */ B(this), o = rn(i), l = /* @__PURE__ */ B(r), c = !t && !/* @__PURE__ */ ye(r) && !/* @__PURE__ */ Re(r) ? l : r;
        return o.has.call(i, c) || ae(r, c) && o.has.call(i, r) || ae(l, c) && o.has.call(i, l) || (i.add(c), Xe(i, "add", c, c)), this;
      },
      set(r, i) {
        !t && !/* @__PURE__ */ ye(i) && !/* @__PURE__ */ Re(i) && (i = /* @__PURE__ */ B(i));
        const o = /* @__PURE__ */ B(this), { has: l, get: c } = rn(o);
        let a = l.call(o, r);
        a || (r = /* @__PURE__ */ B(r), a = l.call(o, r));
        const u = c.call(o, r);
        return o.set(r, i), a ? ae(i, u) && Xe(o, "set", r, i) : Xe(o, "add", r, i), this;
      },
      delete(r) {
        const i = /* @__PURE__ */ B(this), { has: o, get: l } = rn(i);
        let c = o.call(i, r);
        c || (r = /* @__PURE__ */ B(r), c = o.call(i, r)), l && l.call(i, r);
        const a = i.delete(r);
        return c && Xe(i, "delete", r, void 0), a;
      },
      clear() {
        const r = /* @__PURE__ */ B(this), i = r.size !== 0, o = r.clear();
        return i && Xe(
          r,
          "clear",
          void 0,
          void 0
        ), o;
      }
    }
  ), [
    "keys",
    "values",
    "entries",
    Symbol.iterator
  ].forEach((r) => {
    n[r] = po(r, e, t);
  }), n;
}
function Cs(e, t) {
  const n = ho(e, t);
  return (s, r, i) => r === "__v_isReactive" ? !e : r === "__v_isReadonly" ? e : r === "__v_isShallow" ? t : r === "__v_raw" ? s : Reflect.get(
    q(n, r) && r in s ? n : s,
    r,
    i
  );
}
const go = {
  get: /* @__PURE__ */ Cs(!1, !1)
}, mo = {
  get: /* @__PURE__ */ Cs(!1, !0)
}, bo = {
  get: /* @__PURE__ */ Cs(!0, !1)
};
const Wr = /* @__PURE__ */ new WeakMap(), qr = /* @__PURE__ */ new WeakMap(), zr = /* @__PURE__ */ new WeakMap(), vo = /* @__PURE__ */ new WeakMap();
function yo(e) {
  switch (e) {
    case "Object":
    case "Array":
      return 1;
    case "Map":
    case "Set":
    case "WeakMap":
    case "WeakSet":
      return 2;
    default:
      return 0;
  }
}
// @__NO_SIDE_EFFECTS__
function Rn(e) {
  return /* @__PURE__ */ Re(e) ? e : Ts(
    e,
    !1,
    fo,
    go,
    Wr
  );
}
// @__NO_SIDE_EFFECTS__
function _o(e) {
  return Ts(
    e,
    !1,
    ao,
    mo,
    qr
  );
}
// @__NO_SIDE_EFFECTS__
function is(e) {
  return Ts(
    e,
    !0,
    uo,
    bo,
    zr
  );
}
function Ts(e, t, n, s, r) {
  if (!G(e) || e.__v_raw && !(t && e.__v_isReactive) || e.__v_skip || !Object.isExtensible(e))
    return e;
  const i = r.get(e);
  if (i)
    return i;
  const o = yo(ki(e));
  if (o === 0)
    return e;
  const l = new Proxy(
    e,
    o === 2 ? s : n
  );
  return r.set(e, l), l;
}
// @__NO_SIDE_EFFECTS__
function Ie(e) {
  return /* @__PURE__ */ Re(e) ? /* @__PURE__ */ Ie(e.__v_raw) : !!(e && e.__v_isReactive);
}
// @__NO_SIDE_EFFECTS__
function Re(e) {
  return !!(e && e.__v_isReadonly);
}
// @__NO_SIDE_EFFECTS__
function ye(e) {
  return !!(e && e.__v_isShallow);
}
// @__NO_SIDE_EFFECTS__
function Fn(e) {
  return e ? !!e.__v_raw : !1;
}
// @__NO_SIDE_EFFECTS__
function B(e) {
  const t = e && e.__v_raw;
  return t ? /* @__PURE__ */ B(t) : e;
}
function Es(e) {
  return !q(e, "__v_skip") && Object.isExtensible(e) && Or(e, "__v_skip", !0), e;
}
const we = (e) => G(e) ? /* @__PURE__ */ Rn(e) : e, ot = (e) => G(e) ? /* @__PURE__ */ is(e) : e;
// @__NO_SIDE_EFFECTS__
function ee(e) {
  return e ? e.__v_isRef === !0 : !1;
}
// @__NO_SIDE_EFFECTS__
function fe(e) {
  return xo(e, !1);
}
function xo(e, t) {
  return /* @__PURE__ */ ee(e) ? e : new wo(e, t);
}
class wo {
  constructor(t, n) {
    this.dep = new Pn(), this.__v_isRef = !0, this.__v_isShallow = !1, this._rawValue = n ? t : /* @__PURE__ */ B(t), this._value = n ? t : we(t), this.__v_isShallow = n;
  }
  get value() {
    return this.dep.track(), this._value;
  }
  set value(t) {
    const n = this._rawValue, s = this.__v_isShallow || /* @__PURE__ */ ye(t) || /* @__PURE__ */ Re(t);
    t = s ? t : /* @__PURE__ */ B(t), ae(t, n) && (this._rawValue = t, this._value = s ? t : we(t), this.dep.trigger());
  }
}
function E(e) {
  return /* @__PURE__ */ ee(e) ? e.value : e;
}
const So = {
  get: (e, t, n) => t === "__v_raw" ? e : E(Reflect.get(e, t, n)),
  set: (e, t, n, s) => {
    const r = e[t];
    return /* @__PURE__ */ ee(r) && !/* @__PURE__ */ ee(n) ? (r.value = n, !0) : Reflect.set(e, t, n, s);
  }
};
function Jr(e) {
  return /* @__PURE__ */ Ie(e) ? e : new Proxy(e, So);
}
class Co {
  constructor(t) {
    this.__v_isRef = !0, this._value = void 0;
    const n = this.dep = new Pn(), { get: s, set: r } = t(n.track.bind(n), n.trigger.bind(n));
    this._get = s, this._set = r;
  }
  get value() {
    return this._value = this._get();
  }
  set value(t) {
    this._set(t);
  }
}
function To(e) {
  return new Co(e);
}
// @__NO_SIDE_EFFECTS__
function Eo(e) {
  const t = I(e) ? new Array(e.length) : {};
  for (const n in e)
    t[n] = Ao(e, n);
  return t;
}
class Oo {
  constructor(t, n, s) {
    this._object = t, this._defaultValue = s, this.__v_isRef = !0, this._value = void 0, this._key = Ee(n) ? n : String(n), this._raw = /* @__PURE__ */ B(t);
    let r = !0, i = t;
    if (!I(t) || Ee(this._key) || !On(this._key))
      do
        r = !/* @__PURE__ */ Fn(i) || /* @__PURE__ */ ye(i);
      while (r && (i = i.__v_raw));
    this._shallow = r;
  }
  get value() {
    let t = this._object[this._key];
    return this._shallow && (t = E(t)), this._value = t === void 0 ? this._defaultValue : t;
  }
  set value(t) {
    if (this._shallow && /* @__PURE__ */ ee(this._raw[this._key])) {
      const n = this._object[this._key];
      if (/* @__PURE__ */ ee(n)) {
        n.value = t;
        return;
      }
    }
    this._object[this._key] = t;
  }
  get dep() {
    return so(this._raw, this._key);
  }
}
function Ao(e, t, n) {
  return new Oo(e, t, n);
}
class Mo {
  constructor(t, n, s) {
    this.fn = t, this.setter = n, this._value = void 0, this.dep = new Pn(this), this.__v_isRef = !0, this.deps = void 0, this.depsTail = void 0, this.flags = 16, this.globalVersion = Wt - 1, this.next = void 0, this.effect = this, this.__v_isReadonly = !n, this.isSSR = s;
  }
  /**
   * @internal
   */
  notify() {
    if (this.flags |= 16, !(this.flags & 8) && // avoid infinite self recursion
    Z !== this)
      return jr(this, !0), !0;
  }
  get value() {
    const t = this.dep.track();
    return Lr(this), t && (t.version = this.dep.version), this._value;
  }
  set value(t) {
    this.setter && this.setter(t);
  }
}
// @__NO_SIDE_EFFECTS__
function Po(e, t, n = !1) {
  let s, r;
  return V(e) ? s = e : (s = e.get, r = e.set), new Mo(s, r, n);
}
const ln = {}, gn = /* @__PURE__ */ new WeakMap();
let at;
function Io(e, t = !1, n = at) {
  if (n) {
    let s = gn.get(n);
    s || gn.set(n, s = []), s.push(e);
  }
}
function Ro(e, t, n = z) {
  const { immediate: s, deep: r, once: i, scheduler: o, augmentJob: l, call: c, onStop: a } = n, u = (D) => r ? D : /* @__PURE__ */ ye(D) || r === !1 || r === 0 ? He(D, 1) : He(D);
  let p, y, C, T, O = !1, $ = !1;
  if (/* @__PURE__ */ ee(e) ? (y = () => e.value, O = /* @__PURE__ */ ye(e)) : /* @__PURE__ */ Ie(e) ? (y = () => u(e), O = !0) : I(e) ? ($ = !0, O = e.some((D) => /* @__PURE__ */ Ie(D) || /* @__PURE__ */ ye(D)), y = () => e.map((D) => {
    if (/* @__PURE__ */ ee(D))
      return D.value;
    if (/* @__PURE__ */ Ie(D))
      return u(D);
    if (V(D))
      return c ? c(D, 2) : D();
  })) : V(e) ? t ? y = c ? () => c(e, 2) : e : y = () => {
    if (C) {
      Be();
      try {
        C();
      } finally {
        We();
      }
    }
    const D = at;
    at = p;
    try {
      return c ? c(e, 3, [T]) : e(T);
    } finally {
      at = D;
    }
  } : y = Ue, t && r) {
    const D = y, Q = r === !0 ? 1 / 0 : r;
    y = () => He(D(), $ ? Q + 1 : Q);
  }
  const R = _s(), P = () => {
    p.stop(), R && R.active && bs(R.effects, p);
  };
  let H = !1;
  if (i && t) {
    const D = t;
    t = (...Q) => {
      H = !0;
      try {
        return D(...Q);
      } finally {
        P();
      }
    };
  }
  let L = $ ? new Array(e.length).fill(ln) : ln;
  const k = (D) => {
    if (!(H || !(p.flags & 1) || !p.dirty && !D))
      if (t) {
        const Q = p.run();
        if (D || r || O || ($ ? Q.some((N, K) => ae(N, L[K])) : ae(Q, L))) {
          const N = at;
          Be();
          try {
            C && C(), at = p;
            const K = [
              Q,
              // pass undefined as the old value when it's changed for the first time
              L === ln ? void 0 : $ && L[0] === ln ? [] : L,
              T
            ];
            L = Q, c ? c(t, 3, K) : (
              // @ts-expect-error
              t(...K)
            );
          } finally {
            at = N, We();
          }
        }
      } else
        p.run();
  };
  return l && l(k), p = new Fr(y), p.scheduler = o ? () => o(k, !1) : k, T = (D) => Io(D, !1, p), C = p.onStop = () => {
    const D = gn.get(p);
    if (D) {
      if (c)
        c(D, 4);
      else
        for (const Q of D) Q();
      gn.delete(p);
    }
  }, a && (p.onStop = () => {
    C(), a();
  }), t ? s ? k(!0) : L = p.run() : o ? o(k.bind(null, !0), !0) : p.run(), P.pause = p.pause.bind(p), P.resume = p.resume.bind(p), P.stop = P, P;
}
function He(e, t = 1 / 0, n) {
  if (t <= 0 || !G(e) || e.__v_skip || (n = n || /* @__PURE__ */ new Map(), (n.get(e) || 0) >= t))
    return e;
  if (n.set(e, t), t--, /* @__PURE__ */ ee(e))
    He(e.value, t, n);
  else if (I(e))
    if (/* @__PURE__ */ Ie(e) && !/* @__PURE__ */ Re(e) && !/* @__PURE__ */ ye(e)) {
      const s = /* @__PURE__ */ B(e);
      de(s, "iterate", Ct);
      for (let r = 0; r < s.length; r++) {
        const i = s[r];
        He(/* @__PURE__ */ ee(i) ? i : we(i), t, n);
      }
    } else
      for (let s = 0; s < e.length; s++)
        He(e[s], t, n);
  else if (vt(e) || rt(e))
    e.forEach((s) => {
      He(s, t, n);
    });
  else if (Tr(e)) {
    for (const r in e)
      He(e[r], t, n);
    const s = /* @__PURE__ */ B(e);
    for (const r of Object.getOwnPropertySymbols(s))
      Object.prototype.propertyIsEnumerable.call(s, r) && He(e[r], t, n);
  }
  return e;
}
function Qt(e, t, n, s) {
  try {
    return s ? e(...s) : e();
  } catch (r) {
    $n(r, t, n);
  }
}
function Fe(e, t, n, s) {
  if (V(e)) {
    const r = Qt(e, t, n, s);
    return r && Sr(r) && r.catch((i) => {
      $n(i, t, n, void 0, !0);
    }), r;
  }
  if (I(e)) {
    const r = [];
    for (let i = 0; i < e.length; i++)
      r.push(Fe(e[i], t, n, s));
    return r;
  }
}
function $n(e, t, n, s = !0, r = !1) {
  const i = t ? t.vnode : null, { errorHandler: o, throwUnhandledErrorInProduction: l } = t && t.appContext.config || z;
  if (t) {
    let c = t.parent;
    const a = t.proxy, u = `https://vuejs.org/error-reference/#runtime-${n}`;
    for (; c; ) {
      const p = c.ec;
      if (p && !c.isUnmounted && // Async failures may outlive stopped scopes whose unmount effects
      // are deferred or discarded by Suspense.
      (!r || c.scope.active)) {
        for (let y = 0; y < p.length; y++)
          if (p[y](e, a, u) === !1)
            return;
      }
      c = c.parent;
    }
    if (o) {
      Be(), Qt(o, null, 10, [
        e,
        a,
        u
      ]), We();
      return;
    }
  }
  Fo(e, n, i, s, l);
}
function Fo(e, t, n, s = !0, r = !1) {
  if (r)
    throw e;
  console.error(e);
}
const be = [];
let Me = -1;
const Ne = [];
let st = null, xt = 0;
const Gr = /* @__PURE__ */ Promise.resolve();
let mn = null;
function jn(e) {
  const t = mn || Gr;
  return e ? t.then(this ? e.bind(this) : e) : t;
}
function $o(e) {
  let t = Me + 1, n = be.length;
  for (; t < n; ) {
    const s = t + n >>> 1, r = be[s], i = qt(r);
    i < e || i === e && r.flags & 2 ? t = s + 1 : n = s;
  }
  return t;
}
function Os(e) {
  if (!(e.flags & 1)) {
    const t = qt(e), n = be[be.length - 1];
    !n || // fast path when the job id is larger than the tail
    !(e.flags & 2) && t >= qt(n) ? be.push(e) : be.splice($o(t), 0, e), e.flags |= 1, Yr();
  }
}
function Yr() {
  mn || (mn = Gr.then(Qr));
}
function jo(e) {
  if (!I(e))
    st && e.id === -1 ? st.splice(xt + 1, 0, e) : e.flags & 1 || (Ne.push(e), e.flags |= 1);
  else
    for (let t = 0; t < e.length; t++)
      Ne.push(e[t]);
  Yr();
}
function Xr(e, t, n, s = Me + 1) {
  for (; s < be.length; s++) {
    const r = be[s];
    if (r && r.flags & 2) {
      if (e && r.id !== e.uid || t !== void 0 && !(r.id >= t))
        continue;
      be.splice(s, 1), s = e ? s - 1 : Me, r.flags & 4 && (r.flags &= -2), r(), r.flags & 4 || (r.flags &= -2);
    }
  }
}
function Zr(e, t, n = 0) {
  if (Ne.length) {
    let s = Ne, r = 0;
    if (t) {
      s = [];
      for (let o = 0; o < Ne.length; o++) {
        const l = Ne[o];
        (l.i !== void 0 ? !l.i || l.i.uid < n : t.has(l)) ? Ne[r++] = l : s.push(l);
      }
    }
    const i = [...new Set(s)].sort((o, l) => qt(o) - qt(l));
    if (Ne.length = r, st) {
      for (let o = 0; o < i.length; o++)
        st.push(i[o]);
      return;
    }
    for (st = i, xt = 0; xt < st.length; xt++) {
      const o = st[xt];
      o.flags & 4 && (o.flags &= -2), o.flags & 8 || o(), o.flags &= -2;
    }
    st = null, xt = 0;
  }
}
let zn = !1;
function Do(e, t) {
  if (zn) {
    e();
    return;
  }
  const n = t === void 0 ? void 0 : new Set(Ne);
  e(), zn = !0;
  try {
    Xr(void 0, t), Zr(void 0, n, t);
  } finally {
    zn = !1;
  }
}
const qt = (e) => e.id == null ? e.flags & 2 ? -1 : 1 / 0 : e.id;
function Qr(e) {
  try {
    for (Me = 0; Me < be.length; Me++) {
      const t = be[Me];
      t && !(t.flags & 8) && (t.flags & 4 && (t.flags &= -2), Qt(
        t,
        t.i,
        t.i ? 15 : 14
      ), t.flags & 4 || (t.flags &= -2));
    }
  } finally {
    for (; Me < be.length; Me++) {
      const t = be[Me];
      t && (t.flags &= -2);
    }
    Me = -1, be.length = 0, Zr(), mn = null, (be.length || Ne.length) && Qr();
  }
}
let Ce = null, ei = null;
function bn(e) {
  const t = Ce;
  return Ce = e, ei = e && e.type.__scopeId || null, t;
}
function Vo(e, t = Ce, n) {
  if (!t || e._n)
    return e;
  const s = (...r) => {
    s._d && sr(-1);
    const i = bn(t), o = bt.length;
    let l;
    try {
      l = e(...r);
    } finally {
      for (let c = bt.length; c > o; c--) Ei();
      bn(i), s._d && sr(1);
    }
    return l;
  };
  return s._n = !0, s._c = !0, s._d = !0, s;
}
function wt(e, t) {
  if (Ce === null)
    return e;
  const n = Hn(Ce), s = e.dirs || (e.dirs = []);
  for (let r = 0; r < t.length; r++) {
    let [i, o, l, c = z] = t[r];
    i && (V(i) && (i = {
      mounted: i,
      updated: i
    }), i.deep && He(o), s.push({
      dir: i,
      instance: n,
      value: o,
      oldValue: void 0,
      arg: l,
      modifiers: c
    }));
  }
  return e;
}
function ft(e, t, n, s) {
  let r = e;
  if (s === "beforeMount")
    e._mount = e;
  else if (s === "beforeUpdate") {
    const l = t && t._mount;
    l && (l._latest = e, e._mount = l);
  } else if (s === "mounted") {
    const l = e._latest;
    e._mount = e._latest = void 0, l && (r = l, l._mount = void 0);
  }
  const i = r.dirs, o = t && t.dirs;
  for (let l = 0; l < i.length; l++) {
    let c = i[l];
    o ? c.oldValue = o[l].value : s === "mounted" && c.oldValue !== void 0 && (c = le({}, c, { oldValue: void 0 }));
    let a = c.dir[s];
    a && (Be(), Fe(a, n, 8, [
      e.el,
      c,
      r,
      t
    ]), We());
  }
}
function Lo(e, t) {
  if (ve) {
    let n = ve.provides;
    const s = ve.parent && ve.parent.provides;
    s === n && (n = ve.provides = Object.create(s)), n[e] = t;
  }
}
function Lt(e, t, n = !1) {
  const s = Fs();
  if (s || mt) {
    let r = mt ? mt._context.provides : s ? s.parent == null || s.ce ? s.vnode.appContext && s.vnode.appContext.provides : s.parent.provides : void 0;
    if (r && e in r)
      return r[e];
    if (arguments.length > 1)
      return n && V(t) ? t.call(s && s.proxy) : t;
  }
}
function Ho() {
  return !!(Fs() || mt);
}
const No = /* @__PURE__ */ Symbol.for("v-scx"), Ko = () => Lt(No);
function ko(e, t) {
  return As(
    e,
    null,
    { flush: "sync" }
  );
}
function St(e, t, n) {
  return As(e, t, n);
}
function As(e, t, n = z) {
  const { immediate: s, deep: r, flush: i, once: o } = n, l = le({}, n), c = t && s || !t && i !== "post";
  let a;
  if (Yt) {
    if (i === "sync") {
      const T = Ko();
      a = T.__watcherHandles || (T.__watcherHandles = []);
    } else if (!c) {
      const T = () => {
      };
      return T.stop = Ue, T.resume = Ue, T.pause = Ue, T;
    }
  }
  let u = ve, p;
  if (u && _s() !== u.scope)
    if (u.scope.active) {
      const T = u.scope.run(() => new ys());
      T.run(
        () => Rr(
          () => (
            // deferred: the watchers this unmount stops still report to the owner
            Promise.resolve().then(() => {
              u = null, p && (p.i = null);
            })
          )
        )
      ), l.onStop = () => T.stop();
    } else
      u = null;
  l.call = (T, O, $) => Fe(T, u, O, $);
  let y = !1;
  i === "post" ? l.scheduler = (T) => {
    T.i = u, ge(T, u && u.suspense);
  } : i !== "sync" && (y = !0, l.scheduler = (T, O) => {
    O ? T() : Os(T);
  }), l.augmentJob = (T) => {
    p = T, t && (T.flags |= 4), y && (T.flags |= 2, u && (T.id = u.uid, T.i = u));
  };
  const C = Ro(e, t, l);
  return Yt && (a ? a.push(C) : c && C()), C;
}
function Uo(e, t, n) {
  const s = this.proxy, r = te(e) ? e.includes(".") ? ti(s, e) : () => s[e] : e.bind(s, s);
  let i;
  V(t) ? i = t : (i = t.handler, n = t);
  const o = en(this), l = As(r, i.bind(s), n);
  return o(), l;
}
function ti(e, t) {
  const n = t.split(".");
  return () => {
    let s = e;
    for (let r = 0; r < n.length && s; r++)
      s = s[n[r]];
    return s;
  };
}
const Bo = /* @__PURE__ */ Symbol("_vte"), Dn = (e) => e.__isTeleport, Jn = /* @__PURE__ */ Symbol("_leaveCb");
function Wo(e) {
  let t = e[0];
  if (e.length > 1) {
    for (const n of e)
      if (n.type !== $e) {
        t = n;
        break;
      }
  }
  return t;
}
function ni(e) {
  if (!Ms(e))
    return Dn(e.type) && e.children ? Wo(e.children) : e;
  if (e.component)
    return e.component.subTree;
  const { shapeFlag: t, children: n } = e;
  if (n) {
    if (t & 16)
      return n[0];
    if (t & 32 && V(n.default))
      return n.default();
  }
}
function Ht(e, t) {
  if (e.shapeFlag & 6 && e.component) {
    e.transition = t;
    const n = e.component.subTree;
    Ht(
      Dn(n.type) && ni(n) || n,
      t
    );
  } else if (e.shapeFlag & 128) {
    const n = e.suspense;
    if (n) {
      const s = n.isHydrating ? n.pendingBranch : n.activeBranch;
      s && Ht(s, t.clone(s));
    } else
      e.ssContent.transition = t.clone(e.ssContent), e.ssFallback.transition = t.clone(e.ssFallback);
  } else if (e.transition = t, e.type === pe && I(e.children)) {
    const n = pi(e.children, !1);
    n && Ht(n, t);
  }
}
function os(e) {
  if (e.component)
    return os(e.component.subTree);
  if (e.type === pe) {
    const t = I(e.children) && pi(e.children, !1);
    return t ? os(t) : void 0;
  }
  if (e.type !== $e)
    return e;
}
// @__NO_SIDE_EFFECTS__
function si(e, t) {
  return V(e) ? (
    // #8236: extend call and options.name access are considered side-effects
    // by Rollup, so we have to wrap it in a pure-annotated IIFE.
    le({ name: e.name }, t, { setup: e })
  ) : e;
}
function ri(e) {
  e.ids = [e.ids[0] + e.ids[2]++ + "-", 0, 0];
}
function Js(e, t) {
  let n;
  return !!((n = Object.getOwnPropertyDescriptor(e, t)) && !n.configurable);
}
const vn = /* @__PURE__ */ new WeakMap();
function Nt(e, t, n, s, r = !1) {
  if (I(e)) {
    e.forEach(
      (O, $) => Nt(
        O,
        t && (I(t) ? t[$] : t),
        n,
        s,
        r
      )
    );
    return;
  }
  if (Kt(s) && !r) {
    s.shapeFlag & 512 && s.type.__asyncResolved && s.component.subTree.component && Nt(e, t, n, s.component.subTree);
    return;
  }
  const i = s.shapeFlag & 4 ? Hn(s.component) : s.el, o = r ? null : i, { i: l, r: c } = e, a = t && t.r, u = l.refs === z ? l.refs = {} : l.refs, p = l.setupState, y = /* @__PURE__ */ B(p), C = p === z ? wr : (O) => Js(u, O) ? !1 : q(y, O), T = (O, $) => !($ && Js(u, $));
  if (a != null && a !== c) {
    if (Gs(t), te(a))
      u[a] = null, C(a) && (p[a] = null);
    else if (/* @__PURE__ */ ee(a)) {
      const O = t;
      T(a, O.k) && (a.value = null), O.k && (u[O.k] = null);
    }
  }
  if (V(c))
    Qt(c, l, 12, [o, u]);
  else {
    const O = te(c), $ = /* @__PURE__ */ ee(c);
    if (O || $) {
      const R = () => {
        if (e.f) {
          const P = O ? C(c) ? p[c] : u[c] : T() || !e.k ? c.value : u[e.k];
          if (r)
            I(P) && bs(P, i);
          else if (I(P))
            P.includes(i) || P.push(i);
          else if (O)
            u[c] = [i], C(c) && (p[c] = u[c]);
          else {
            const H = [i];
            T(c, e.k) && (c.value = H), e.k && (u[e.k] = H);
          }
        } else O ? (u[c] = o, C(c) && (p[c] = o)) : $ && (T(c, e.k) && (c.value = o), e.k && (u[e.k] = o));
      };
      if (o) {
        const P = () => {
          R(), vn.delete(e);
        };
        P.id = -1, vn.set(e, P), ge(P, n);
      } else
        Gs(e), R();
    }
  }
}
function Gs(e) {
  const t = vn.get(e);
  t && (t.flags |= 8, vn.delete(e));
}
Mn().requestIdleCallback;
Mn().cancelIdleCallback;
const Kt = (e) => !!e.type.__asyncLoader, Ms = (e) => e.type.__isKeepAlive;
function qo(e, t) {
  ii(e, "a", t);
}
function zo(e, t) {
  ii(e, "da", t);
}
function ii(e, t, n = ve) {
  const s = e.__wdc || (e.__wdc = () => {
    let r = n;
    for (; r; ) {
      if (r.isDeactivated)
        return;
      r = r.parent;
    }
    return e();
  });
  if (zt(t, s, n), n) {
    let r = n.parent;
    for (; r && r.parent; )
      Ms(r.parent.vnode) && Jo(s, t, n, r), r = r.parent;
  }
}
function Jo(e, t, n, s) {
  const r = zt(
    t,
    e,
    s,
    !0
    /* prepend */
  ), i = zt(
    "um",
    () => bs(s[t], r),
    n
  );
  i.flags = 16;
}
function zt(e, t, n = ve, s = !1) {
  if (n) {
    const r = n[e] || (n[e] = []), i = t.__weh || (t.__weh = (...o) => {
      Be();
      const l = en(n), c = Fe(t, n, e, o);
      return l(), We(), c;
    });
    return s ? r.unshift(i) : r.push(i), i;
  }
}
const et = (e) => (t, n = ve) => {
  (!Yt || e === "sp") && zt(e, (...s) => t(...s), n);
}, Go = et("bm"), oi = et("m"), Yo = et(
  "bu"
), Xo = et("u"), li = et(
  "bum"
), Zo = et("um"), Qo = et(
  "sp"
), el = et("rtg"), tl = et("rtc");
function nl(e, t = ve) {
  zt("ec", e, t);
}
const sl = /* @__PURE__ */ Symbol.for("v-ndc");
function Rt(e, t, n, s) {
  let r;
  const i = n, o = I(e);
  if (o || te(e)) {
    const l = o && /* @__PURE__ */ Ie(e);
    let c = !1, a = !1;
    l && (c = !/* @__PURE__ */ ye(e), a = /* @__PURE__ */ Re(e), e = In(e)), r = new Array(e.length);
    for (let u = 0, p = e.length; u < p; u++)
      r[u] = t(
        c ? a ? ot(we(e[u])) : we(e[u]) : e[u],
        u,
        void 0,
        i
      );
  } else if (typeof e == "number")
    if (!Number.isInteger(e) || e < 0)
      r = [];
    else {
      r = new Array(e);
      for (let l = 0; l < e; l++)
        r[l] = t(l + 1, l, void 0, i);
    }
  else if (G(e))
    if (e[Symbol.iterator])
      r = Array.from(
        e,
        (l, c) => t(l, c, void 0, i)
      );
    else {
      const l = Object.keys(e);
      r = new Array(l.length);
      for (let c = 0, a = l.length; c < a; c++) {
        const u = l[c];
        r[c] = t(e[u], u, c, i);
      }
    }
  else
    r = [];
  return r;
}
const ls = (e) => e ? Ii(e) ? Hn(e) : ls(e.parent) : null, kt = (
  // Move PURE marker to new line to workaround compiler discarding it
  // due to type annotation
  /* @__PURE__ */ le(/* @__PURE__ */ Object.create(null), {
    $: (e) => e,
    $el: (e) => e.vnode.el,
    $data: (e) => e.data,
    $props: (e) => e.props,
    $attrs: (e) => e.attrs,
    $slots: (e) => e.slots,
    $refs: (e) => e.refs,
    $parent: (e) => ls(e.parent),
    $root: (e) => ls(e.root),
    $host: (e) => e.ce,
    $emit: (e) => e.emit,
    $options: (e) => fi(e),
    $forceUpdate: (e) => e.f || (e.f = () => {
      Os(e.update);
    }),
    $nextTick: (e) => e.n || (e.n = jn.bind(e.proxy)),
    $watch: (e) => Uo.bind(e)
  })
), Gn = (e, t) => e !== z && !e.__isScriptSetup && q(e, t), rl = {
  get({ _: e }, t) {
    if (t === "__v_skip")
      return !0;
    const { ctx: n, setupState: s, data: r, props: i, accessCache: o, type: l, appContext: c } = e;
    if (t[0] !== "$") {
      const y = o[t];
      if (y !== void 0)
        switch (y) {
          case 1:
            return s[t];
          case 2:
            return r[t];
          case 4:
            return n[t];
          case 3:
            return i[t];
        }
      else {
        if (Gn(s, t))
          return o[t] = 1, s[t];
        if (r !== z && q(r, t))
          return o[t] = 2, r[t];
        if (q(i, t))
          return o[t] = 3, i[t];
        if (n !== z && q(n, t))
          return o[t] = 4, n[t];
        cs && (o[t] = 0);
      }
    }
    const a = kt[t];
    let u, p;
    if (a)
      return t === "$attrs" && de(e.attrs, "get", ""), a(e);
    if (
      // css module (injected by vue-loader)
      (u = l.__cssModules) && (u = u[t])
    )
      return u;
    if (n !== z && q(n, t))
      return o[t] = 4, n[t];
    if (
      // global properties
      p = c.config.globalProperties, q(p, t)
    )
      return p[t];
  },
  set({ _: e }, t, n) {
    const { data: s, setupState: r, ctx: i } = e;
    return Gn(r, t) ? (r[t] = n, !0) : s !== z && q(s, t) ? (s[t] = n, !0) : q(e.props, t) || t[0] === "$" && t.slice(1) in e ? !1 : (i[t] = n, !0);
  },
  has({
    _: { data: e, setupState: t, accessCache: n, ctx: s, appContext: r, props: i, type: o }
  }, l) {
    let c;
    return !!(n[l] || e !== z && l[0] !== "$" && q(e, l) || Gn(t, l) || q(i, l) || q(s, l) || q(kt, l) || q(r.config.globalProperties, l) || (c = o.__cssModules) && c[l]);
  },
  defineProperty(e, t, n) {
    return n.get != null ? e._.accessCache[t] = 0 : q(n, "value") && this.set(e, t, n.value, null), Reflect.defineProperty(e, t, n);
  }
};
function yn(e) {
  return I(e) ? e.reduce(
    (t, n) => (t[n] = null, t),
    {}
  ) : e;
}
function il(e, t) {
  return !e || !t ? e || t : I(e) && I(t) ? e.concat(t) : le({}, yn(e), yn(t));
}
let cs = !0;
function ol(e) {
  const t = fi(e), n = e.proxy, s = e.ctx;
  cs = !1, t.beforeCreate && Ys(t.beforeCreate, e, "bc");
  const {
    // state
    data: r,
    computed: i,
    methods: o,
    watch: l,
    provide: c,
    inject: a,
    // lifecycle
    created: u,
    beforeMount: p,
    mounted: y,
    beforeUpdate: C,
    updated: T,
    activated: O,
    deactivated: $,
    beforeDestroy: R,
    beforeUnmount: P,
    destroyed: H,
    unmounted: L,
    render: k,
    renderTracked: D,
    renderTriggered: Q,
    errorCaptured: N,
    serverPrefetch: K,
    // public API
    expose: se,
    inheritAttrs: Se,
    // assets
    components: je,
    directives: tt,
    filters: Ot
  } = t;
  if (a && ll(a, s, null), o)
    for (const U in o) {
      const X = o[U];
      V(X) && (s[U] = X.bind(n));
    }
  if (r) {
    const U = r.call(n, n);
    G(U) && (e.data = /* @__PURE__ */ Rn(U));
  }
  if (cs = !0, i)
    for (const U in i) {
      const X = i[U], lt = V(X) ? X.bind(n, n) : V(X.get) ? X.get.bind(n, n) : Ue, nn = !V(X) && V(X.set) ? X.set.bind(n) : Ue, ct = Nn({
        get: lt,
        set: nn
      });
      Object.defineProperty(s, U, {
        enumerable: !0,
        configurable: !0,
        get: () => ct.value,
        set: (Oe) => ct.value = Oe
      });
    }
  if (l)
    for (const U in l)
      ci(l[U], s, n, U);
  if (c) {
    const U = V(c) ? c.call(n) : c;
    Reflect.ownKeys(U).forEach((X) => {
      Lo(X, U[X]);
    });
  }
  u && Ys(u, e, "c");
  function ne(U, X) {
    I(X) ? X.forEach((lt) => U(lt.bind(n))) : X && U(X.bind(n));
  }
  if (ne(Go, p), ne(oi, y), ne(Yo, C), ne(Xo, T), ne(qo, O), ne(zo, $), ne(nl, N), ne(tl, D), ne(el, Q), ne(li, P), ne(Zo, L), ne(Qo, K), I(se))
    if (se.length) {
      const U = e.exposed || (e.exposed = {});
      se.forEach((X) => {
        Object.defineProperty(U, X, {
          get: () => n[X],
          set: (lt) => n[X] = lt,
          enumerable: !0
        });
      });
    } else e.exposed || (e.exposed = {});
  k && e.render === Ue && (e.render = k), Se != null && (e.inheritAttrs = Se), je && (e.components = je), tt && (e.directives = tt), K && ri(e);
}
function ll(e, t, n = Ue) {
  I(e) && (e = fs(e));
  for (const s in e) {
    const r = e[s];
    let i;
    G(r) ? "default" in r ? i = Lt(
      r.from || s,
      r.default,
      !0
    ) : i = Lt(r.from || s) : i = Lt(r), /* @__PURE__ */ ee(i) ? Object.defineProperty(t, s, {
      enumerable: !0,
      configurable: !0,
      get: () => i.value,
      set: (o) => i.value = o
    }) : t[s] = i;
  }
}
function Ys(e, t, n) {
  Fe(
    I(e) ? e.map((s) => s.bind(t.proxy)) : e.bind(t.proxy),
    t,
    n
  );
}
function ci(e, t, n, s) {
  let r = s.includes(".") ? ti(n, s) : () => n[s];
  if (te(e)) {
    const i = t[e];
    V(i) && St(r, i);
  } else if (V(e))
    St(r, e.bind(n));
  else if (G(e))
    if (I(e))
      e.forEach((i) => ci(i, t, n, s));
    else {
      const i = V(e.handler) ? e.handler.bind(n) : t[e.handler];
      V(i) && St(r, i, e);
    }
}
function fi(e) {
  const t = e.type, { mixins: n, extends: s } = t, {
    mixins: r,
    optionsCache: i,
    config: { optionMergeStrategies: o }
  } = e.appContext, l = i.get(t);
  let c;
  return l ? c = l : !r.length && !n && !s ? c = t : (c = {}, r.length && r.forEach(
    (a) => _n(c, a, o, !0)
  ), _n(c, t, o)), G(t) && i.set(t, c), c;
}
function _n(e, t, n, s = !1) {
  const { mixins: r, extends: i } = t;
  i && _n(e, i, n, !0), r && r.forEach(
    (o) => _n(e, o, n, !0)
  );
  for (const o in t)
    if (!(s && o === "expose")) {
      const l = cl[o] || n && n[o];
      e[o] = l ? l(e[o], t[o]) : t[o];
    }
  return e;
}
const cl = {
  data: Xs,
  props: Zs,
  emits: Zs,
  // objects
  methods: Ft,
  computed: Ft,
  // lifecycle
  beforeCreate: he,
  created: he,
  beforeMount: he,
  mounted: he,
  beforeUpdate: he,
  updated: he,
  beforeDestroy: he,
  beforeUnmount: he,
  destroyed: he,
  unmounted: he,
  activated: he,
  deactivated: he,
  errorCaptured: he,
  serverPrefetch: he,
  // assets
  components: Ft,
  directives: Ft,
  // watch
  watch: ul,
  // provide / inject
  provide: Xs,
  inject: fl
};
function Xs(e, t) {
  return t ? e ? function() {
    return le(
      V(e) ? e.call(this, this) : e,
      V(t) ? t.call(this, this) : t
    );
  } : t : e;
}
function fl(e, t) {
  return Ft(fs(e), fs(t));
}
function fs(e) {
  if (I(e)) {
    const t = {};
    for (let n = 0; n < e.length; n++)
      t[e[n]] = e[n];
    return t;
  }
  return e;
}
function he(e, t) {
  return e ? [...new Set([].concat(e, t))] : t;
}
function Ft(e, t) {
  return e ? le(/* @__PURE__ */ Object.create(null), e, t) : t;
}
function Zs(e, t) {
  return e ? I(e) && I(t) ? [.../* @__PURE__ */ new Set([...e, ...t])] : le(
    /* @__PURE__ */ Object.create(null),
    yn(e),
    yn(t ?? {})
  ) : t;
}
function ul(e, t) {
  if (!e) return t;
  if (!t) return e;
  const n = le(/* @__PURE__ */ Object.create(null), e);
  for (const s in t)
    n[s] = he(e[s], t[s]);
  return n;
}
function ui() {
  return {
    app: null,
    config: {
      isNativeTag: wr,
      performance: !1,
      globalProperties: {},
      optionMergeStrategies: {},
      errorHandler: void 0,
      warnHandler: void 0,
      compilerOptions: {}
    },
    mixins: [],
    components: {},
    directives: {},
    provides: /* @__PURE__ */ Object.create(null),
    optionsCache: /* @__PURE__ */ new WeakMap(),
    propsCache: /* @__PURE__ */ new WeakMap(),
    emitsCache: /* @__PURE__ */ new WeakMap()
  };
}
let al = 0;
function dl(e, t) {
  return function(s, r = null) {
    V(s) || (s = le({}, s)), r != null && !G(r) && (r = null);
    const i = ui(), o = /* @__PURE__ */ new WeakSet(), l = [];
    let c = !1;
    const a = i.app = {
      _uid: al++,
      _component: s,
      _props: r,
      _container: null,
      _context: i,
      _instance: null,
      version: Ul,
      get config() {
        return i.config;
      },
      set config(u) {
      },
      use(u, ...p) {
        return o.has(u) || (u && V(u.install) ? (o.add(u), u.install(a, ...p)) : V(u) && (o.add(u), u(a, ...p))), a;
      },
      mixin(u) {
        return i.mixins.includes(u) || i.mixins.push(u), a;
      },
      component(u, p) {
        return p ? (i.components[u] = p, a) : i.components[u];
      },
      directive(u, p) {
        return p ? (i.directives[u] = p, a) : i.directives[u];
      },
      mount(u, p, y) {
        if (!c) {
          const C = a._ceVNode || Ze(s, r);
          return C.appContext = i, y === !0 ? y = "svg" : y === !1 && (y = void 0), e(C, u, y), c = !0, a._container = u, u.__vue_app__ = a, Hn(C.component);
        }
      },
      onUnmount(u) {
        l.push(u);
      },
      unmount() {
        c && (Fe(
          l,
          a._instance,
          16
        ), e(null, a._container), delete a._container.__vue_app__);
      },
      provide(u, p) {
        return i.provides[u] = p, a;
      },
      runWithContext(u) {
        const p = mt;
        mt = a;
        try {
          return u();
        } finally {
          mt = p;
        }
      }
    };
    return a;
  };
}
let mt = null;
function pl(e, t, n = z) {
  const s = Fs(), r = Te(t), i = Qe(t), o = ai(e, r), l = To((c, a) => {
    let u, p = z, y;
    return ko(() => {
      const C = e[r];
      ae(u, C) && (u = C, a());
    }), {
      get() {
        return c(), n.get ? n.get(u) : u;
      },
      set(C) {
        const T = n.set ? n.set(C) : C;
        if (!ae(T, u) && !(p !== z && ae(C, p)))
          return;
        const O = s.vnode.props, $ = !!(O && // check if parent has passed v-model
        (t in O || r in O || i in O) && (`onUpdate:${t}` in O || `onUpdate:${r}` in O || `onUpdate:${i}` in O));
        $ || (u = C, a()), s.emit(`update:${t}`, T), ae(C, p) && (ae(C, T) && !ae(T, y) || // #13524: browsers differ in when they flush microtasks between
        // event listeners. If a v-model listener emits an intermediate value
        // and a following listener restores the model to its previous prop
        // value before parent updates are flushed, the parent render can be
        // deduped as having no prop change. Force a local update so DOM state
        // such as an input's value is synchronized back to the current model.
        $ && p !== z && !ae(T, u)) && a(), p = C, y = T;
      }
    };
  });
  return l[Symbol.iterator] = () => {
    let c = 0;
    return {
      next() {
        return c < 2 ? { value: c++ ? o || z : l, done: !1 } : { done: !0 };
      }
    };
  }, l;
}
const ai = (e, t) => t === "modelValue" || t === "model-value" ? e.modelModifiers : e[`${t}Modifiers`] || e[`${Te(t)}Modifiers`] || e[`${Qe(t)}Modifiers`];
function hl(e, t, ...n) {
  if (e.isUnmounted) return;
  const s = e.vnode.props || z;
  let r = n;
  const i = t.startsWith("update:"), o = i && ai(s, t.slice(7));
  o && (o.trim && (r = n.map((u) => te(u) ? u.trim() : u)), o.number && (r = r.map(Xt)));
  let l, c = s[l = kn(t)] || // also try camelCase event handler (#2249)
  s[l = kn(Te(t))];
  !c && i && (c = s[l = kn(Qe(t))]), c && Fe(
    c,
    e,
    6,
    r
  );
  const a = s[l + "Once"];
  if (a) {
    if (!e.emitted)
      e.emitted = {};
    else if (e.emitted[l])
      return;
    e.emitted[l] = !0, Fe(
      a,
      e,
      6,
      r
    );
  }
}
const gl = /* @__PURE__ */ new WeakMap();
function di(e, t, n = !1) {
  const s = n ? gl : t.emitsCache, r = s.get(e);
  if (r !== void 0)
    return r;
  const i = e.emits;
  let o = {}, l = !1;
  if (!V(e)) {
    const c = (a) => {
      const u = di(a, t, !0);
      u && (l = !0, le(o, u));
    };
    !n && t.mixins.length && t.mixins.forEach(c), e.extends && c(e.extends), e.mixins && e.mixins.forEach(c);
  }
  return !i && !l ? (G(e) && s.set(e, null), null) : (I(i) ? i.forEach((c) => o[c] = null) : le(o, i), G(e) && s.set(e, o), o);
}
function Vn(e, t) {
  return !e || !Tn(t) ? !1 : (t = t.slice(2), t = t === "Once" ? t : t.replace(/Once$/, ""), q(e, t[0].toLowerCase() + t.slice(1)) || q(e, Qe(t)) || q(e, t));
}
function Qs(e) {
  const {
    type: t,
    vnode: n,
    proxy: s,
    withProxy: r,
    propsOptions: [i],
    slots: o,
    attrs: l,
    emit: c,
    render: a,
    renderCache: u,
    props: p,
    data: y,
    setupState: C,
    ctx: T,
    inheritAttrs: O
  } = e, $ = bn(e);
  let R, P;
  try {
    if (n.shapeFlag & 4) {
      const L = r || s, k = L;
      R = Ke(
        a.call(
          k,
          L,
          u,
          p,
          C,
          y,
          T
        )
      ), P = l;
    } else {
      const L = t;
      R = Ke(
        L.length > 1 ? L(
          p,
          { attrs: l, slots: o, emit: c }
        ) : L(
          p,
          null
        )
      ), P = t.props ? l : ml(l);
    }
  } catch (L) {
    bt.length = 0, $n(L, e, 1), R = Ze($e);
  }
  let H = R;
  if (P && O !== !1) {
    const L = Object.keys(P), { shapeFlag: k } = H;
    L.length && k & 7 && (i && L.some(En) && (P = bl(
      P,
      i
    )), H = Tt(H, P, !1, !0));
  }
  if (n.dirs && (H = Tt(H, null, !1, !0), H.dirs = H.dirs ? H.dirs.concat(n.dirs) : n.dirs), n.transition) {
    const L = Dn(H.type) && ni(H) || H;
    Ht(L, n.transition);
  }
  return R = H, bn($), R;
}
function pi(e, t = !0) {
  let n;
  for (let s = 0; s < e.length; s++) {
    const r = e[s];
    if (Rs(r)) {
      if (r.type !== $e || r.children === "v-if") {
        if (n)
          return;
        n = r;
      }
    } else
      return;
  }
  return n;
}
const ml = (e) => {
  let t;
  for (const n in e)
    (n === "class" || n === "style" || Tn(n)) && ((t || (t = {}))[n] = e[n]);
  return t;
}, bl = (e, t) => {
  const n = {};
  for (const s in e)
    (!En(s) || !(s.slice(9) in t)) && (n[s] = e[s]);
  return n;
};
function vl(e, t, n) {
  const { props: s, children: r, component: i } = e, { props: o, children: l, patchFlag: c } = t, a = i.emitsOptions;
  if (t.dirs || t.transition)
    return !0;
  if (n && c >= 0) {
    if (c & 1024)
      return !0;
    if (c & 16)
      return s ? er(s, o, a) : !!o;
    if (c & 8) {
      const u = t.dynamicProps;
      for (let p = 0; p < u.length; p++) {
        const y = u[p];
        if (hi(o, s, y) && !Vn(a, y))
          return !0;
      }
    }
  } else
    return (r || l) && (!l || !l.$stable) ? !0 : s === o ? !1 : s ? o ? er(s, o, a) : !0 : !!o;
  return !1;
}
function er(e, t, n) {
  const s = Object.keys(t);
  if (s.length !== Object.keys(e).length)
    return !0;
  for (let r = 0; r < s.length; r++) {
    const i = s[r];
    if (!q(e, i) || hi(t, e, i) && !Vn(n, i))
      return !0;
  }
  return !1;
}
function hi(e, t, n) {
  const s = e[n], r = t[n];
  return n === "style" && G(s) && G(r) ? !it(s, r) : s !== r;
}
function yl({ vnode: e, parent: t, suspense: n }, s) {
  for (; t; ) {
    const r = t.subTree;
    if (r.suspense && r.suspense.activeBranch === e && (r.suspense.vnode.el = r.el = s, e = r), r === e)
      (e = t.vnode).el = s, t = t.parent;
    else
      break;
  }
  n && n.activeBranch === e && (n.vnode.el = s);
}
const gi = {}, mi = () => Object.create(gi), bi = (e) => Object.getPrototypeOf(e) === gi;
function _l(e, t, n, s = !1) {
  const r = {}, i = mi();
  e.propsDefaults = /* @__PURE__ */ Object.create(null), vi(e, t, r, i);
  for (const o in e.propsOptions[0])
    o in r || (r[o] = void 0);
  n ? e.props = s ? r : /* @__PURE__ */ _o(r) : e.type.props ? e.props = r : e.props = i, e.attrs = i;
}
function xl(e, t, n, s) {
  const {
    props: r,
    attrs: i,
    vnode: { patchFlag: o }
  } = e, l = /* @__PURE__ */ B(r), [c] = e.propsOptions;
  let a = !1;
  if (
    // always force full diff in dev
    // - #1942 if hmr is enabled with sfc component
    // - vite#872 non-sfc component used by sfc component
    (s || o > 0) && !(o & 16)
  ) {
    if (o & 8) {
      const u = e.vnode.dynamicProps;
      for (let p = 0; p < u.length; p++) {
        let y = u[p];
        if (Vn(e.emitsOptions, y))
          continue;
        const C = t[y];
        if (c)
          if (q(i, y))
            C !== i[y] && (i[y] = C, a = !0);
          else {
            const T = Te(y);
            r[T] = us(
              c,
              l,
              T,
              C,
              e,
              !1
            );
          }
        else
          C !== i[y] && (i[y] = C, a = !0);
      }
    }
  } else {
    vi(e, t, r, i) && (a = !0);
    let u;
    for (const p in l)
      (!t || // for camelCase
      !q(t, p) && // it's possible the original props was passed in as kebab-case
      // and converted to camelCase (#955)
      ((u = Qe(p)) === p || !q(t, u))) && (c ? n && // for camelCase
      (n[p] !== void 0 || // for kebab-case
      n[u] !== void 0) && (r[p] = us(
        c,
        l,
        p,
        void 0,
        e,
        !0
      )) : delete r[p]);
    if (i !== l)
      for (const p in i)
        (!t || !q(t, p)) && (delete i[p], a = !0);
  }
  a && Xe(e.attrs, "set", "");
}
function vi(e, t, n, s) {
  const [r, i] = e.propsOptions;
  let o = !1, l;
  if (t)
    for (let c in t) {
      if (jt(c))
        continue;
      const a = t[c];
      let u;
      r && q(r, u = Te(c)) ? !i || !i.includes(u) ? n[u] = a : (l || (l = {}))[u] = a : Vn(e.emitsOptions, c) || (!(c in s) || a !== s[c]) && (s[c] = a, o = !0);
    }
  if (i) {
    const c = /* @__PURE__ */ B(n), a = l || z;
    for (let u = 0; u < i.length; u++) {
      const p = i[u];
      n[p] = us(
        r,
        c,
        p,
        a[p],
        e,
        !q(a, p)
      );
    }
  }
  return o;
}
function us(e, t, n, s, r, i) {
  const o = e[n];
  if (o != null) {
    const l = q(o, "default");
    if (l && s === void 0) {
      const c = o.default;
      if (o.type !== Function && !o.skipFactory && V(c)) {
        const { propsDefaults: a } = r;
        if (n in a)
          s = a[n];
        else {
          const u = en(r);
          s = a[n] = c.call(
            null,
            t
          ), u();
        }
      } else
        s = c;
      r.ce && r.ce._setProp(n, s);
    }
    o[
      0
      /* shouldCast */
    ] && (i && !l ? s = !1 : o[
      1
      /* shouldCastTrue */
    ] && (s === "" || s === Qe(n)) && (s = !0));
  }
  return s;
}
const wl = /* @__PURE__ */ new WeakMap();
function yi(e, t, n = !1) {
  const s = n ? wl : t.propsCache, r = s.get(e);
  if (r)
    return r;
  const i = e.props, o = {}, l = [];
  let c = !1;
  if (!V(e)) {
    const u = (p) => {
      c = !0;
      const [y, C] = yi(p, t, !0);
      le(o, y), C && l.push(...C);
    };
    !n && t.mixins.length && t.mixins.forEach(u), e.extends && u(e.extends), e.mixins && e.mixins.forEach(u);
  }
  if (!i && !c)
    return G(e) && s.set(e, pt), pt;
  if (I(i))
    for (let u = 0; u < i.length; u++) {
      const p = Te(i[u]);
      tr(p) && (o[p] = z);
    }
  else if (i)
    for (const u in i) {
      const p = Te(u);
      if (tr(p)) {
        const y = i[u], C = o[p] = I(y) || V(y) ? { type: y } : le({}, y), T = C.type;
        let O = !1, $ = !0;
        if (I(T))
          for (let R = 0; R < T.length; ++R) {
            const P = T[R], H = V(P) && P.name;
            if (H === "Boolean") {
              O = !0;
              break;
            } else H === "String" && ($ = !1);
          }
        else
          O = V(T) && T.name === "Boolean";
        C[
          0
          /* shouldCast */
        ] = O, C[
          1
          /* shouldCastTrue */
        ] = $, (O || q(C, "default")) && l.push(p);
      }
    }
  const a = [o, l];
  return G(e) && s.set(e, a), a;
}
function tr(e) {
  return e[0] !== "$" && !jt(e);
}
const Ps = (e) => e === "_" || e === "_ctx" || e === "$stable", Is = (e) => I(e) ? e.map(Ke) : [Ke(e)], Sl = (e, t, n) => {
  if (t._n)
    return t;
  const s = Vo((...r) => Is(t(...r)), n);
  return s._c = !1, s;
}, _i = (e, t, n) => {
  const s = e._ctx;
  for (const r in e) {
    if (Ps(r)) continue;
    const i = e[r];
    if (V(i))
      t[r] = Sl(r, i, s);
    else if (i != null) {
      const o = Is(i);
      t[r] = () => o;
    }
  }
}, xi = (e, t) => {
  const n = Is(t);
  e.slots.default = () => n;
}, wi = (e, t, n) => {
  for (const s in t)
    (n || !Ps(s)) && (e[s] = t[s]);
}, Cl = (e, t, n) => {
  const s = e.slots = mi();
  if (e.vnode.shapeFlag & 32) {
    const r = t._;
    r ? (wi(s, t, n), n && Or(s, "_", r, !0)) : _i(t, s);
  } else t && xi(e, t);
}, Tl = (e, t, n) => {
  const { vnode: s, slots: r } = e;
  let i = !0, o = z;
  if (s.shapeFlag & 32) {
    const l = t._;
    l ? n && l === 1 ? i = !1 : wi(r, t, n) : (i = !t.$stable, _i(t, r)), o = t;
  } else t && (xi(e, t), o = { default: 1 });
  if (i)
    for (const l in r)
      !Ps(l) && o[l] == null && delete r[l];
}, ge = Il;
function El(e) {
  return Ol(e);
}
function Ol(e, t) {
  const n = Mn();
  n.__VUE__ = !0;
  const {
    insert: s,
    remove: r,
    patchProp: i,
    createElement: o,
    createText: l,
    createComment: c,
    setText: a,
    setElementText: u,
    parentNode: p,
    nextSibling: y,
    setScopeId: C = Ue,
    insertStaticContent: T
  } = e, O = (f, d, h, v = null, g = null, b = null, w = void 0, x = null, _ = !!d.dynamicChildren) => {
    if (f === d)
      return;
    f && !It(f, d) && (v = sn(f), Oe(f, g, b, !0), f = null), d.patchFlag === -2 && (_ = !1, d.dynamicChildren = null), d.dynamicChildren && f && f.dynamicChildren && f.dynamicChildren.hasOnce && (d.dynamicChildren === pt && (d.dynamicChildren = []), d.dynamicChildren.hasOnce = !0);
    const { type: m, ref: A, shapeFlag: S } = d;
    switch (m) {
      case Ln:
        $(f, d, h, v);
        break;
      case $e:
        R(f, d, h, v);
        break;
      case Xn:
        f == null && P(d, h, v, w);
        break;
      case pe:
        je(
          f,
          d,
          h,
          v,
          g,
          b,
          w,
          x,
          _
        );
        break;
      default:
        S & 1 ? k(
          f,
          d,
          h,
          v,
          g,
          b,
          w,
          x,
          _
        ) : S & 6 ? tt(
          f,
          d,
          h,
          v,
          g,
          b,
          w,
          x,
          _
        ) : (S & 64 || S & 128) && m.process(
          f,
          d,
          h,
          v,
          g,
          b,
          w,
          x,
          _,
          Mt
        );
    }
    A != null && g ? Nt(A, f && f.ref, b, d || f, !d) : A == null && f && f.ref != null && Nt(f.ref, null, b, f, !0);
  }, $ = (f, d, h, v) => {
    if (f == null)
      s(
        d.el = l(d.children),
        h,
        v
      );
    else {
      const g = d.el = f.el;
      d.children !== f.children && a(g, d.children);
    }
  }, R = (f, d, h, v) => {
    f == null ? s(
      d.el = c(d.children || ""),
      h,
      v
    ) : d.el = f.el;
  }, P = (f, d, h, v) => {
    [f.el, f.anchor] = T(
      f.children,
      d,
      h,
      v,
      f.el,
      f.anchor
    );
  }, H = ({ el: f, anchor: d }, h, v) => {
    let g;
    for (; f && f !== d; )
      g = y(f), s(f, h, v), f = g;
    s(d, h, v);
  }, L = ({ el: f, anchor: d }) => {
    let h;
    for (; f && f !== d; )
      h = y(f), r(f), f = h;
    r(d);
  }, k = (f, d, h, v, g, b, w, x, _) => {
    if (d.type === "svg" ? w = "svg" : d.type === "math" && (w = "mathml"), f == null)
      D(
        d,
        h,
        v,
        g,
        b,
        w,
        x,
        _
      );
    else {
      const m = f.el && f.el._isVueCE ? f.el : null;
      try {
        m && m._beginPatch(), K(
          f,
          d,
          g,
          b,
          w,
          x,
          _
        );
      } finally {
        m && m._endPatch();
      }
    }
  }, D = (f, d, h, v, g, b, w, x) => {
    let _, m;
    const { props: A, shapeFlag: S, transition: M, dirs: j } = f;
    if (_ = f.el = o(
      f.type,
      b,
      A && A.is,
      A
    ), S & 8 ? u(_, f.children) : S & 16 && N(
      f.children,
      _,
      null,
      v,
      g,
      Yn(f, b),
      w,
      x
    ), j && ft(f, null, v, "created"), Q(_, f, f.scopeId, w, v), A) {
      for (const Y in A)
        Y !== "value" && !jt(Y) && i(_, Y, null, A[Y], b, v);
      "value" in A && i(_, "value", null, A.value, b), (m = A.onVnodeBeforeMount) && Le(m, v, f);
    }
    j && ft(f, null, v, "beforeMount");
    const W = Al(g, M);
    W ? M.beforeEnter(_) : M && !M.persisted && (_[Pl] = !0), s(_, d, h), ((m = A && A.onVnodeMounted) || W || j) && ge(() => {
      m && Le(m, v, f), W && M.enter(_), j && ft(f, null, v, "mounted");
    }, g);
  }, Q = (f, d, h, v, g) => {
    if (h && C(f, h), v)
      for (let b = 0; b < v.length; b++)
        C(f, v[b]);
    if (g) {
      let b = g.subTree;
      if (d === b || Ti(b.type) && (b.ssContent === d || b.ssFallback === d)) {
        const w = g.vnode;
        Q(
          f,
          w,
          w.scopeId,
          w.slotScopeIds,
          g.parent
        );
      }
    }
  }, N = (f, d, h, v, g, b, w, x, _ = 0) => {
    for (let m = _; m < f.length; m++) {
      const A = f[m] = x ? Ye(f[m]) : Ke(f[m]);
      O(
        null,
        A,
        d,
        h,
        v,
        g,
        b,
        w,
        x
      );
    }
  }, K = (f, d, h, v, g, b, w) => {
    const x = d.el = f.el;
    let { patchFlag: _, dynamicChildren: m, dirs: A } = d;
    _ |= f.patchFlag & 16;
    const S = f.props || z, M = d.props || z;
    let j;
    if (h && ut(h, !1), (j = M.onVnodeBeforeUpdate) && Le(j, h, d, f), A && ft(d, f, h, "beforeUpdate"), h && ut(h, !0), // #6385 the old vnode may be a user-wrapped non-isomorphic block
    // Force full diff when block metadata is unstable.
    m && (!f.dynamicChildren || f.dynamicChildren.length !== m.length) && (_ = 0, w = !1, m = null), (S.innerHTML && M.innerHTML == null || S.textContent && M.textContent == null) && u(x, ""), m ? se(
      f.dynamicChildren,
      m,
      x,
      h,
      v,
      Yn(d, g),
      b
    ) : w || X(
      f,
      d,
      x,
      null,
      h,
      v,
      Yn(d, g),
      b,
      !1
    ), _ > 0) {
      if (_ & 16)
        Se(x, S, M, h, g);
      else if (_ & 2 && S.class !== M.class && i(x, "class", null, M.class, g), _ & 4 && i(x, "style", S.style, M.style, g), _ & 8) {
        const W = d.dynamicProps;
        for (let Y = 0; Y < W.length; Y++) {
          const J = W[Y], re = S[J], ce = M[J];
          (ce !== re || J === "value") && i(x, J, re, ce, g, h);
        }
      }
      _ & 1 && f.children !== d.children && u(x, d.children);
    } else !w && m == null && Se(x, S, M, h, g);
    ((j = M.onVnodeUpdated) || A) && ge(() => {
      j && Le(j, h, d, f), A && ft(d, f, h, "updated");
    }, v);
  }, se = (f, d, h, v, g, b, w) => {
    for (let x = 0; x < d.length; x++) {
      const _ = f[x], m = d[x], A = _.el || Ut(_), S = (
        // oldVNode may be an errored async setup() component inside Suspense
        // which will not have a mounted element
        A && // - In the case of a Fragment, we need to provide the actual parent
        // of the Fragment itself so it can move its children.
        (_.type === pe || // - In the case of different nodes, there is going to be a replacement
        // which also requires the correct parent container
        !It(_, m) || // - In the case of a component, it could contain anything.
        _.shapeFlag & 198) ? p(A) : (
          // In other cases, the parent container is not actually used so we
          // just pass the block element here to avoid a DOM parentNode call.
          h
        )
      );
      O(
        _,
        m,
        S,
        null,
        v,
        g,
        b,
        w,
        !0
      );
    }
  }, Se = (f, d, h, v, g) => {
    if (d !== h) {
      if (d !== z)
        for (const b in d)
          !jt(b) && !(b in h) && i(
            f,
            b,
            d[b],
            null,
            g,
            v
          );
      for (const b in h) {
        if (jt(b)) continue;
        const w = h[b], x = d[b];
        w !== x && b !== "value" && i(f, b, x, w, g, v);
      }
      "value" in h && i(f, "value", d.value, h.value, g);
    }
  }, je = (f, d, h, v, g, b, w, x, _) => {
    const m = d.el = f ? f.el : l(""), A = d.anchor = f ? f.anchor : l("");
    let { patchFlag: S, dynamicChildren: M, slotScopeIds: j } = d;
    j && (x = x ? x.concat(j) : j), f == null ? (s(m, h, v), s(A, h, v), N(
      // #10007
      // such fragment like `<></>` will be compiled into
      // a fragment which doesn't have a children.
      // In this case fallback to an empty array
      d.children || [],
      h,
      A,
      g,
      b,
      w,
      x,
      _
    )) : S > 0 && S & 64 && M && // #2715 the previous fragment could've been a BAILed one as a result
    // of renderSlot() with no valid children
    f.dynamicChildren && f.dynamicChildren.length === M.length ? (se(
      f.dynamicChildren,
      M,
      h,
      g,
      b,
      w,
      x
    ), // #2080 if the stable fragment has a key, it's a <template v-for> that may
    //  get moved around. Make sure all root level vnodes inherit el.
    // #2134 or if it's a component root, it may also get moved around
    // as the component is being moved.
    (d.key != null || g && d === g.subTree) && Si(
      f,
      d,
      !0
      /* shallow */
    )) : X(
      f,
      d,
      h,
      A,
      g,
      b,
      w,
      x,
      _
    );
  }, tt = (f, d, h, v, g, b, w, x, _) => {
    d.slotScopeIds = x, f == null ? d.shapeFlag & 512 ? g.ctx.activate(
      d,
      h,
      v,
      w,
      _
    ) : Ot(
      d,
      h,
      v,
      g,
      b,
      w,
      _
    ) : tn(f, d, _);
  }, Ot = (f, d, h, v, g, b, w) => {
    const x = f.component = Vl(
      f,
      v,
      g
    );
    if (Ms(f) && (x.ctx.renderer = Mt), Ll(x, !1, w), x.asyncDep) {
      if (g && g.registerDep(
        x,
        ne,
        w,
        b
      ), !f.el) {
        const _ = x.subTree = Ze($e);
        R(null, _, d, h), f.placeholder = _.el;
      }
    } else
      ne(
        x,
        f,
        d,
        h,
        g,
        b,
        w
      );
  }, tn = (f, d, h) => {
    const v = d.component = f.component;
    if (vl(f, d, h))
      if (v.asyncDep && !v.asyncResolved) {
        d.el = f.el, d.placeholder = f.placeholder, U(v, d, h);
        return;
      } else
        v.next = d, v.update();
    else
      d.el = f.el, d.placeholder = f.placeholder, v.vnode = d;
  }, ne = (f, d, h, v, g, b, w) => {
    const x = () => {
      if (f.isMounted) {
        let { next: S, bu: M, u: j, parent: W, vnode: Y } = f;
        {
          const De = Ci(f);
          if (De) {
            S && (S.el = Y.el, U(f, S, w)), De.asyncDep.then(() => {
              const qe = () => {
                f.job.flags & 8 || (g && g.pendingBranch ? ge(qe, g) : m());
              };
              qe.flags = 48, ge(qe, g);
            });
            return;
          }
        }
        let J = S, re;
        ut(f, !1), S ? (S.el = Y.el, U(f, S, w)) : S = Y, M && an(M), (re = S.props && S.props.onVnodeBeforeUpdate) && Le(re, W, S, Y), ut(f, !0);
        const ce = Qs(f), Ae = f.subTree;
        f.subTree = ce, O(
          Ae,
          ce,
          // parent may have changed if it's in a teleport. a root that is a
          // pending async component only has its placeholder comment
          p(
            Ae.el || Ut(Ae)
          ),
          // anchor may have changed if it's in a fragment
          sn(Ae),
          f,
          g,
          b
        ), S.el = ce.el, J === null && yl(f, ce.el), j && ge(j, g), (re = S.props && S.props.onVnodeUpdated) && ge(
          () => Le(re, W, S, Y),
          g
        );
      } else {
        let S;
        const { el: M, props: j } = d, { bm: W, m: Y, parent: J, root: re, type: ce } = f, Ae = Kt(d);
        ut(f, !1), W && an(W), !Ae && (S = j && j.onVnodeBeforeMount) && Le(S, J, d), ut(f, !0);
        {
          re.ce && re.ce._hasShadowRoot() && re.ce._injectChildStyle(
            ce,
            f.parent ? f.parent.type : void 0
          );
          const De = f.subTree = Qs(f);
          O(
            null,
            De,
            h,
            v,
            f,
            g,
            b
          ), d.el = De.el;
        }
        if (Y && ge(Y, g), !Ae && (S = j && j.onVnodeMounted)) {
          const De = d;
          ge(
            () => Le(S, J, De),
            g
          );
        }
        (d.shapeFlag & 256 || J && Kt(J.vnode) && J.vnode.shapeFlag & 256) && f.a && ge(f.a, g), f.isMounted = !0, d = h = v = null;
      }
    };
    f.scope.on();
    const _ = f.effect = new Fr(x);
    f.scope.off();
    const m = f.update = _.run.bind(_), A = f.job = _.runIfDirty.bind(_);
    A.i = f, A.id = f.uid, _.scheduler = () => Os(A), ut(f, !0), m();
  }, U = (f, d, h) => {
    d.component = f;
    const v = f.vnode.props;
    f.vnode = d, f.next = null, xl(f, d.props, v, h), Tl(f, d.children, h), Be(), Xr(f), We();
  }, X = (f, d, h, v, g, b, w, x, _ = !1) => {
    const m = f && f.children, A = f ? f.shapeFlag : 0, S = d.children, { patchFlag: M, shapeFlag: j } = d;
    if (M > 0) {
      if (M & 128) {
        nn(
          m,
          S,
          h,
          v,
          g,
          b,
          w,
          x,
          _
        );
        return;
      } else if (M & 256) {
        lt(
          m,
          S,
          h,
          v,
          g,
          b,
          w,
          x,
          _
        );
        return;
      }
    }
    j & 8 ? (A & 16 && At(m, g, b), S !== m && u(h, S)) : A & 16 ? j & 16 ? nn(
      m,
      S,
      h,
      v,
      g,
      b,
      w,
      x,
      _
    ) : At(m, g, b, !0) : (A & 8 && u(h, ""), j & 16 && N(
      S,
      h,
      v,
      g,
      b,
      w,
      x,
      _
    ));
  }, lt = (f, d, h, v, g, b, w, x, _) => {
    f = f || pt, d = d || pt;
    const m = f.length, A = d.length, S = Math.min(m, A);
    let M;
    for (M = 0; M < S; M++) {
      const j = d[M] = _ ? Ye(d[M]) : Ke(d[M]);
      O(
        f[M],
        j,
        h,
        null,
        g,
        b,
        w,
        x,
        _
      );
    }
    m > A ? At(
      f,
      g,
      b,
      !0,
      !1,
      S
    ) : N(
      d,
      h,
      v,
      g,
      b,
      w,
      x,
      _,
      S
    );
  }, nn = (f, d, h, v, g, b, w, x, _) => {
    let m = 0;
    const A = d.length;
    let S = f.length - 1, M = A - 1;
    for (; m <= S && m <= M; ) {
      const j = f[m], W = d[m] = _ ? Ye(d[m]) : Ke(d[m]);
      if (It(j, W))
        O(
          j,
          W,
          h,
          null,
          g,
          b,
          w,
          x,
          _
        );
      else
        break;
      m++;
    }
    for (; m <= S && m <= M; ) {
      const j = f[S], W = d[M] = _ ? Ye(d[M]) : Ke(d[M]);
      if (It(j, W))
        O(
          j,
          W,
          h,
          null,
          g,
          b,
          w,
          x,
          _
        );
      else
        break;
      S--, M--;
    }
    if (m > S) {
      if (m <= M) {
        const j = M + 1, W = j < A ? d[j].el : v;
        for (; m <= M; )
          O(
            null,
            d[m] = _ ? Ye(d[m]) : Ke(d[m]),
            h,
            W,
            g,
            b,
            w,
            x,
            _
          ), m++;
      }
    } else if (m > M)
      for (; m <= S; )
        Oe(f[m], g, b, !0), m++;
    else {
      const j = m, W = m, Y = /* @__PURE__ */ new Map();
      for (m = W; m <= M; m++) {
        const _e = d[m] = _ ? Ye(d[m]) : Ke(d[m]);
        _e.key != null && Y.set(_e.key, m);
      }
      let J, re = 0;
      const ce = M - W + 1;
      let Ae = !1, De = 0;
      const qe = new Array(ce);
      for (m = 0; m < ce; m++) qe[m] = 0;
      for (m = j; m <= S; m++) {
        const _e = f[m];
        if (re >= ce) {
          Oe(_e, g, b, !0);
          continue;
        }
        let Ve;
        if (_e.key != null)
          Ve = Y.get(_e.key);
        else
          for (J = W; J <= M; J++)
            if (qe[J - W] === 0 && It(_e, d[J])) {
              Ve = J;
              break;
            }
        Ve === void 0 ? Oe(_e, g, b, !0) : (qe[Ve - W] = m + 1, Ve >= De ? De = Ve : Ae = !0, O(
          _e,
          d[Ve],
          h,
          null,
          g,
          b,
          w,
          x,
          _
        ), re++);
      }
      const Vs = Ae ? Ml(qe) : pt;
      for (J = Vs.length - 1, m = ce - 1; m >= 0; m--) {
        const _e = W + m, Ve = d[_e], Ls = d[_e + 1], Hs = _e + 1 < A ? (
          // #13559, #14173 fallback to el placeholder for unresolved async component
          Ls.el || Ut(Ls)
        ) : v;
        qe[m] === 0 ? O(
          null,
          Ve,
          h,
          Hs,
          g,
          b,
          w,
          x,
          _
        ) : Ae && (J < 0 || m !== Vs[J] ? ct(Ve, h, Hs, 2) : J--);
      }
    }
  }, ct = (f, d, h, v, g = null) => {
    const { el: b, type: w, transition: x, children: _, shapeFlag: m } = f;
    if (m & 6) {
      ct(f.component.subTree, d, h, v);
      return;
    }
    if (m & 128) {
      f.suspense.move(d, h, v);
      return;
    }
    if (m & 64) {
      w.move(f, d, h, Mt);
      return;
    }
    if (w === pe) {
      s(b, d, h);
      for (let S = 0; S < _.length; S++)
        ct(_[S], d, h, v);
      s(f.anchor, d, h);
      return;
    }
    if (w === Xn) {
      H(f, d, h);
      return;
    }
    if (v !== 2 && m & 1 && x)
      if (v === 0)
        x.persisted && !b[Jn] ? s(b, d, h) : (x.beforeEnter(b), s(b, d, h), ge(() => x.enter(b), g));
      else {
        const { leave: S, delayLeave: M, afterLeave: j } = x, W = () => {
          f.ctx.isUnmounted ? r(b) : s(b, d, h);
        }, Y = () => {
          const J = b._isLeaving || !!b[Jn];
          b._isLeaving && b[Jn](
            !0
            /* cancelled */
          ), x.persisted && !J ? W() : S(b, () => {
            W(), j && j();
          });
        };
        M ? M(b, W, Y) : Y();
      }
    else
      s(b, d, h);
  }, Oe = (f, d, h, v = !1, g = !1) => {
    const {
      type: b,
      props: w,
      ref: x,
      children: _,
      dynamicChildren: m,
      shapeFlag: A,
      patchFlag: S,
      dirs: M,
      cacheIndex: j,
      memo: W
    } = f;
    if ((S === -2 || m && m.hasOnce) && (g = !1), x != null && (Be(), Nt(x, null, h, f, !0), We()), j != null && (!f.ctx || f.ctx === d) && (d.renderCache[j] = void 0), A & 256 && d.ctx.deactivate(f))
      return;
    const Y = A & 1 && M, J = !Kt(f);
    let re;
    if (J && (re = w && w.onVnodeBeforeUnmount) && Le(re, d, f), A & 6)
      Ni(f.component, h, v);
    else {
      if (A & 128) {
        f.suspense.unmount(h, v);
        return;
      }
      Y && ft(f, null, d, "beforeUnmount"), A & 64 ? f.type.remove(
        f,
        d,
        h,
        Mt,
        v
      ) : m && // #5154
      // when v-once is used inside a block, setBlockTracking(-1) marks the
      // parent block with hasOnce: true
      // so that it doesn't take the fast path during unmount - otherwise
      // components nested in v-once are never unmounted.
      !m.hasOnce && // #1153: fast path should not be taken for non-stable (v-for) fragments
      (b !== pe || S > 0 && S & 64) ? At(
        m,
        d,
        h,
        !1,
        !0
      ) : (b === pe && S & 384 || !g && A & 16) && At(_, d, h), v && $s(f);
    }
    const ce = W != null && j == null;
    (J && (re = w && w.onVnodeUnmounted) || Y || ce) && ge(() => {
      re && Le(re, d, f), Y && ft(f, null, d, "unmounted"), ce && (f.el = null);
    }, h);
  }, $s = (f) => {
    const { type: d, el: h, anchor: v, transition: g } = f, b = d === pe;
    if (b && !g) {
      js(h, v);
      return;
    }
    if (d === Xn) {
      L(f), g && !g.persisted && g.afterLeave && g.afterLeave();
      return;
    }
    const w = b ? os(f) : f, x = () => {
      b ? p(h) && js(h, v) : r(h), g && !g.persisted && g.afterLeave && g.afterLeave();
    };
    if (w && w.shapeFlag & 1 && g && !g.persisted) {
      const { leave: _, delayLeave: m } = g, A = w.el, S = () => _(A, x);
      m ? m(A, x, S) : S();
    } else
      x();
  }, js = (f, d) => {
    let h;
    for (; f !== d; )
      h = y(f), r(f), f = h;
    r(d);
  }, Ni = (f, d, h) => {
    const { bum: v, scope: g, job: b, subTree: w, um: x, m: _, a: m } = f;
    nr(_), nr(m), v && an(v), g.stop(), b ? (b.flags |= 8, Oe(w, f, d, h)) : w && (w.transition = f.vnode.transition, Oe(w, f, d, h)), x && ge(x, d);
    const A = () => {
      f.isUnmounted = !0;
    };
    A.flags = 16, ge(A, d);
  }, At = (f, d, h, v = !1, g = !1, b = 0) => {
    for (let w = b; w < f.length; w++)
      Oe(f[w], d, h, v, g);
  }, sn = (f) => {
    if (f.shapeFlag & 6)
      return sn(f.component.subTree);
    if (f.shapeFlag & 128)
      return f.suspense.next();
    const d = y(f.anchor || f.el), h = d && d[Bo];
    return h ? y(h) : d;
  }, Ds = (f, d, h) => {
    const v = f && d._vnode ? void 0 : f && f.component ? f.component.uid : Dl();
    Do(() => {
      f == null ? d._vnode && Oe(d._vnode, null, null, !0) : O(
        d._vnode || null,
        f,
        d,
        null,
        null,
        null,
        h
      ), d._vnode = f;
    }, v);
  }, Mt = {
    p: O,
    um: Oe,
    m: ct,
    r: $s,
    mt: Ot,
    mc: N,
    pc: X,
    pbc: se,
    n: sn,
    o: e
  };
  return {
    render: Ds,
    hydrate: void 0,
    createApp: dl(Ds)
  };
}
function Yn({ type: e, props: t }, n) {
  return n === "svg" && e === "foreignObject" || n === "mathml" && e === "annotation-xml" && t && t.encoding && t.encoding.includes("html") ? void 0 : n;
}
function ut({ effect: e, job: t }, n) {
  n ? (e.flags |= 32, t.flags |= 4) : (e.flags &= -33, t.flags &= -5);
}
function Al(e, t) {
  return (!e || e && !e.pendingBranch) && t && !t.persisted;
}
function Si(e, t, n = !1) {
  const s = e.children, r = t.children;
  if (I(s) && I(r))
    for (let i = 0; i < s.length; i++) {
      const o = s[i];
      let l = r[i];
      l.shapeFlag & 1 && !l.dynamicChildren && ((l.patchFlag <= 0 || l.patchFlag === 32) && (l = r[i] = Ye(r[i]), l.el = o.el), !n && l.patchFlag !== -2 && Si(o, l)), l.type === Ln && (l.patchFlag === -1 && (l = r[i] = Ye(l)), l.el = o.el), l.type === $e && !l.el && (l.el = o.el);
    }
}
function Ml(e) {
  const t = e.slice(), n = [0];
  let s, r, i, o, l;
  const c = e.length;
  for (s = 0; s < c; s++) {
    const a = e[s];
    if (a !== 0) {
      if (r = n[n.length - 1], e[r] < a) {
        t[s] = r, n.push(s);
        continue;
      }
      for (i = 0, o = n.length - 1; i < o; )
        l = i + o >> 1, e[n[l]] < a ? i = l + 1 : o = l;
      a < e[n[i]] && (i > 0 && (t[s] = n[i - 1]), n[i] = s);
    }
  }
  for (i = n.length, o = n[i - 1]; i-- > 0; )
    n[i] = o, o = t[o];
  return n;
}
function Ci(e) {
  const t = e.subTree.component;
  if (t)
    return t.asyncDep && !t.asyncResolved ? t : Ci(t);
}
function nr(e) {
  if (e)
    for (let t = 0; t < e.length; t++)
      e[t].flags |= 8;
}
function Ut(e) {
  if (e.placeholder)
    return e.placeholder;
  const t = e.component;
  if (t)
    return Ut(t.subTree);
  const n = e.suspense;
  return n && n.activeBranch ? Ut(n.activeBranch) : null;
}
const Ti = (e) => e.__isSuspense, Pl = /* @__PURE__ */ Symbol("_deferredEnter");
function Il(e, t) {
  t && t.pendingBranch ? I(e) ? t.effects.push(...e) : t.effects.push(e) : jo(e);
}
const pe = /* @__PURE__ */ Symbol.for("v-fgt"), Ln = /* @__PURE__ */ Symbol.for("v-txt"), $e = /* @__PURE__ */ Symbol.for("v-cmt"), Xn = /* @__PURE__ */ Symbol.for("v-stc"), bt = [];
let xe = null;
function ue(e = !1) {
  bt.push(xe = e ? null : []);
}
function Ei() {
  bt.pop(), xe = bt[bt.length - 1] || null;
}
let Jt = 1;
function sr(e, t = !1) {
  Jt += e, e < 0 && xe && t && (xe.hasOnce = !0);
}
function Oi(e) {
  return e.dynamicChildren = Jt > 0 ? xe || pt : null, Ei(), Jt > 0 && xe && xe.push(e), e;
}
function me(e, t, n, s, r, i) {
  return Oi(
    F(
      e,
      t,
      n,
      s,
      r,
      i,
      !0
    )
  );
}
function Ai(e, t, n, s, r) {
  return Oi(
    Ze(
      e,
      t,
      n,
      s,
      r,
      !0
    )
  );
}
function Rs(e) {
  return e ? e.__v_isVNode === !0 : !1;
}
function It(e, t) {
  return e.type === t.type && e.key === t.key;
}
const Mi = ({ key: e }) => e ?? null, dn = ({
  ref: e,
  ref_key: t,
  ref_for: n
}) => (typeof e == "number" && (e = "" + e), e != null ? te(e) || /* @__PURE__ */ ee(e) || V(e) ? { i: Ce, r: e, k: t, f: !!n } : e : null);
function F(e, t = null, n = null, s = 0, r = null, i = e === pe ? 0 : 1, o = !1, l = !1) {
  const c = {
    __v_isVNode: !0,
    __v_skip: !0,
    type: e,
    props: t,
    key: t && Mi(t),
    ref: t && dn(t),
    scopeId: ei,
    slotScopeIds: null,
    children: n,
    component: null,
    suspense: null,
    ssContent: null,
    ssFallback: null,
    dirs: null,
    transition: null,
    el: null,
    anchor: null,
    target: null,
    targetStart: null,
    targetAnchor: null,
    staticCount: 0,
    shapeFlag: i,
    patchFlag: s,
    dynamicProps: r,
    dynamicChildren: null,
    appContext: null,
    ctx: Ce
  };
  return l ? (xn(c, n), i & 128 && e.normalize(c)) : n && (c.shapeFlag |= te(n) ? 8 : 16), Jt > 0 && // avoid a block node from tracking itself
  !o && // has current parent block
  xe && // presence of a patch flag indicates this node needs patching on updates.
  // component nodes also should always be patched, because even if the
  // component doesn't need to update, it needs to persist the instance on to
  // the next vnode so that it can be properly unmounted later.
  (c.patchFlag > 0 || i & 6) && // the EVENTS flag is only for hydration and if it is the only flag, the
  // vnode should not be considered dynamic due to handler caching.
  c.patchFlag !== 32 && xe.push(c), c;
}
const Ze = Rl;
function Rl(e, t = null, n = null, s = 0, r = null, i = !1) {
  if ((!e || e === sl) && (e = $e), Rs(e)) {
    const l = Tt(
      e,
      t,
      !0
      /* mergeRef: true */
    );
    return n && xn(l, n), Jt > 0 && !i && xe && (l.shapeFlag & 6 ? xe[xe.indexOf(e)] = l : xe.push(l)), l.patchFlag = -2, l;
  }
  if (kl(e) && (e = e.__vccOpts), t) {
    t = Fl(t);
    let { class: l, style: c } = t;
    l && !te(l) && (t.class = Zt(l)), G(c) && (/* @__PURE__ */ Fn(c) && !I(c) && (c = le({}, c)), t.style = vs(c));
  }
  const o = te(e) ? 1 : Ti(e) ? 128 : Dn(e) ? 64 : G(e) ? 4 : V(e) ? 2 : 0;
  return F(
    e,
    t,
    n,
    s,
    r,
    o,
    i,
    !0
  );
}
function Fl(e) {
  return e ? /* @__PURE__ */ Fn(e) ? le({}, e) : bi(e) ? le({}, e[Fi] || e) : e : null;
}
function Tt(e, t, n = !1, s = !1) {
  const { props: r, ref: i, patchFlag: o, children: l, transition: c } = e, a = t ? $l(r || {}, t) : r, u = {
    __v_isVNode: !0,
    __v_skip: !0,
    type: e.type,
    props: a,
    key: a && Mi(a),
    ref: t && t.ref ? (
      // #2078 in the case of <component :is="vnode" ref="extra"/>
      // if the vnode itself already has a ref, cloneVNode will need to merge
      // the refs so the single vnode can be set on multiple refs
      n && i ? I(i) ? i.concat(dn(t)) : [i, dn(t)] : dn(t)
    ) : i,
    scopeId: e.scopeId,
    slotScopeIds: e.slotScopeIds,
    children: l,
    target: e.target,
    targetStart: e.targetStart,
    targetAnchor: e.targetAnchor,
    staticCount: e.staticCount,
    shapeFlag: e.shapeFlag,
    // if the vnode is cloned with extra props, we can no longer assume its
    // existing patch flag to be reliable and need to add the FULL_PROPS flag.
    // note: preserve flag for fragments since they use the flag for children
    // fast paths only.
    patchFlag: t && e.type !== pe ? o === -1 ? 16 : o | 16 : o,
    dynamicProps: e.dynamicProps,
    dynamicChildren: e.dynamicChildren,
    appContext: e.appContext,
    dirs: e.dirs,
    transition: c,
    // These should technically only be non-null on mounted VNodes. However,
    // they *should* be copied for kept-alive vnodes. So we just always copy
    // them since them being non-null during a mount doesn't affect the logic as
    // they will simply be overwritten.
    component: e.component,
    suspense: e.suspense,
    ssContent: e.ssContent && Tt(e.ssContent),
    ssFallback: e.ssFallback && Tt(e.ssFallback),
    placeholder: e.placeholder,
    el: e.el,
    anchor: e.anchor,
    ctx: e.ctx,
    ce: e.ce,
    cacheIndex: e.cacheIndex
  };
  return c && s && Ht(
    u,
    c.clone(u)
  ), u;
}
function as(e = " ", t = 0) {
  return Ze(Ln, null, e, t);
}
function ds(e = "", t = !1) {
  return t ? (ue(), Ai($e, null, e)) : Ze($e, null, e);
}
function Ke(e) {
  return e == null || typeof e == "boolean" ? Ze($e) : I(e) ? Ze(
    pe,
    null,
    // #3666, avoid reference pollution when reusing vnode
    e.slice()
  ) : Rs(e) ? Ye(e) : Ze(Ln, null, String(e));
}
function Ye(e) {
  return e.el === null && e.patchFlag !== -1 || e.memo ? e : Tt(e);
}
function xn(e, t) {
  let n = 0;
  const { shapeFlag: s } = e;
  if (t == null)
    t = null;
  else if (I(t))
    n = 16;
  else if (typeof t == "object")
    if (s & 65) {
      const r = t.default;
      r && (r._c && (r._d = !1), xn(e, r()), r._c && (r._d = !0));
      return;
    } else {
      n = 32;
      const r = t._;
      !r && !bi(t) ? t._ctx = Ce : r === 3 && Ce && (Ce.slots._ === 1 ? t._ = 1 : (t._ = 2, e.patchFlag |= 1024));
    }
  else if (V(t)) {
    if (s & 65) {
      xn(e, { default: t });
      return;
    }
    t = { default: t, _ctx: Ce }, n = 32;
  } else
    t = String(t), s & 64 ? (n = 16, t = [as(t)]) : n = 8;
  e.children = t, e.shapeFlag |= n;
}
function $l(...e) {
  const t = {};
  for (let n = 0; n < e.length; n++) {
    const s = e[n];
    for (const r in s)
      if (r === "class")
        t.class !== s.class && (t.class = Zt([t.class, s.class]));
      else if (r === "style")
        t.style = vs([t.style, s.style]);
      else if (Tn(r)) {
        const i = t[r], o = s[r];
        o && i !== o && !(I(i) && i.includes(o)) ? t[r] = i ? [].concat(i, o) : o : o == null && i == null && // mergeProps({ 'onUpdate:modelValue': undefined }) should not retain
        // the model listener.
        !En(r) && (t[r] = o);
      } else r !== "" && (t[r] = s[r]);
  }
  return t;
}
function Le(e, t, n, s = null) {
  Fe(e, t, 7, [
    n,
    s
  ]);
}
const jl = /* @__PURE__ */ ui();
let Pi = 0;
function Dl() {
  return Pi;
}
function Vl(e, t, n) {
  const s = e.type, r = (t ? t.appContext : e.appContext) || jl, i = {
    uid: Pi++,
    vnode: e,
    type: s,
    parent: t,
    appContext: r,
    root: null,
    // to be immediately set
    next: null,
    subTree: null,
    // will be set synchronously right after creation
    effect: null,
    update: null,
    // will be set synchronously right after creation
    job: null,
    scope: new ys(
      !0
      /* detached */
    ),
    render: null,
    proxy: null,
    exposed: null,
    exposeProxy: null,
    withProxy: null,
    provides: t ? t.provides : Object.create(r.provides),
    ids: t ? t.ids : ["", 0, 0],
    accessCache: null,
    renderCache: [],
    // local resolved assets
    components: null,
    directives: null,
    // resolved props and emits options
    propsOptions: yi(s, r),
    emitsOptions: di(s, r),
    // emit
    emit: null,
    // to be set immediately
    emitted: null,
    // props default value
    propsDefaults: z,
    // inheritAttrs
    inheritAttrs: s.inheritAttrs,
    // state
    ctx: z,
    data: z,
    props: z,
    attrs: z,
    slots: z,
    refs: z,
    setupState: z,
    setupContext: null,
    // suspense related
    suspense: n,
    suspenseId: n ? n.pendingId : 0,
    asyncDep: null,
    asyncResolved: !1,
    // lifecycle hooks
    // not using enums here because it results in computed properties
    isMounted: !1,
    isUnmounted: !1,
    isDeactivated: !1,
    bc: null,
    c: null,
    bm: null,
    m: null,
    bu: null,
    u: null,
    um: null,
    bum: null,
    da: null,
    a: null,
    rtg: null,
    rtc: null,
    ec: null,
    sp: null
  };
  return i.ctx = { _: i }, i.root = t ? t.root : i, i.emit = hl.bind(null, i), e.ce && e.ce(i), i;
}
let ve = null;
const Fs = () => ve || Ce;
let wn, Gt;
{
  const e = Mn(), t = (n, s) => {
    let r;
    return (r = e[n]) || (r = e[n] = []), r.push(s), (i) => {
      r.length > 1 ? r.forEach((o) => o(i)) : r[0](i);
    };
  };
  wn = t(
    "__VUE_INSTANCE_SETTERS__",
    (n) => ve = n
  ), Gt = t(
    "__VUE_SSR_SETTERS__",
    (n) => Yt = n
  );
}
const en = (e) => {
  const t = ve;
  return wn(e), e.scope.on(), () => {
    e.scope.off(), wn(t);
  };
}, rr = () => {
  ve && ve.scope.off(), wn(null);
};
function Ii(e) {
  return e.vnode.shapeFlag & 4;
}
let Yt = !1;
function Ll(e, t = !1, n = !1) {
  t && Gt(t);
  const { props: s, children: r } = e.vnode, i = Ii(e);
  _l(e, s, i, t), Cl(e, r, n || t);
  const o = i ? Hl(e, t) : void 0;
  return t && Gt(!1), o;
}
function Hl(e, t) {
  const n = e.type;
  e.accessCache = /* @__PURE__ */ Object.create(null), e.proxy = new Proxy(e.ctx, rl);
  const { setup: s } = n;
  if (s) {
    Be();
    const r = e.setupContext = s.length > 1 ? Kl(e) : null, i = en(e), o = Qt(
      s,
      e,
      0,
      [
        e.props,
        r
      ]
    ), l = Sr(o);
    if (We(), i(), (l || e.sp) && !Kt(e) && ri(e), l) {
      if (o.then(rr, rr), t)
        return o.then((c) => {
          Gt(!0);
          try {
            ir(e, c, t);
          } finally {
            Gt(!1);
          }
        }).catch((c) => {
          $n(c, e, 0, void 0, !0), e.ssrRender = (a, u) => u("<!---->");
        });
      e.asyncDep = o;
    } else
      ir(e, o);
  } else
    Ri(e);
}
function ir(e, t, n) {
  V(t) ? e.type.__ssrInlineRender ? e.ssrRender = t : e.render = t : G(t) && (e.setupState = Jr(t)), Ri(e);
}
function Ri(e, t, n) {
  const s = e.type;
  e.render || (e.render = s.render || Ue);
  {
    const r = en(e);
    Be();
    try {
      ol(e);
    } finally {
      We(), r();
    }
  }
}
const Fi = /* @__PURE__ */ Symbol(), Nl = {
  get(e, t) {
    return de(e, "get", ""), t === Fi ? e : e[t];
  }
};
function Kl(e) {
  const t = (n) => {
    e.exposed = n || {};
  };
  return {
    attrs: new Proxy(e.attrs, Nl),
    slots: e.slots,
    emit: e.emit,
    expose: t
  };
}
function Hn(e) {
  return e.exposed ? e.exposeProxy || (e.exposeProxy = new Proxy(Jr(Es(e.exposed)), {
    get(t, n) {
      if (n in t)
        return t[n];
      if (n in kt)
        return kt[n](e);
    },
    has(t, n) {
      return n in t || n in kt;
    }
  })) : e.proxy;
}
function kl(e) {
  return V(e) && "__vccOpts" in e;
}
const Nn = (e, t) => /* @__PURE__ */ Po(e, t, Yt), Ul = "3.5.47";
let ps;
const or = typeof window < "u" && window.trustedTypes;
if (or)
  try {
    ps = /* @__PURE__ */ or.createPolicy("vue", {
      createHTML: (e) => e
    });
  } catch {
  }
const $i = ps ? (e) => ps.createHTML(e) : (e) => e, Bl = "http://www.w3.org/2000/svg", Wl = "http://www.w3.org/1998/Math/MathML", Je = typeof document < "u" ? document : null, lr = Je && /* @__PURE__ */ Je.createElement("template"), ql = {
  insert: (e, t, n) => {
    t.insertBefore(e, n || null);
  },
  remove: (e) => {
    const t = e.parentNode;
    t && t.removeChild(e);
  },
  createElement: (e, t, n, s) => {
    const r = t === "svg" ? Je.createElementNS(Bl, e) : t === "mathml" ? Je.createElementNS(Wl, e) : n ? Je.createElement(e, { is: n }) : Je.createElement(e);
    return e === "select" && s && s.multiple != null && r.setAttribute("multiple", s.multiple), r;
  },
  createText: (e) => Je.createTextNode(e),
  createComment: (e) => Je.createComment(e),
  setText: (e, t) => {
    e.nodeValue = t;
  },
  setElementText: (e, t) => {
    e.textContent = t;
  },
  parentNode: (e) => e.parentNode,
  nextSibling: (e) => e.nextSibling,
  querySelector: (e) => Je.querySelector(e),
  setScopeId(e, t) {
    e.setAttribute(t, "");
  },
  // __UNSAFE__
  // Reason: innerHTML.
  // Static content here can only come from compiled templates.
  // As long as the user only uses trusted templates, this is safe.
  insertStaticContent(e, t, n, s, r, i) {
    const o = n ? n.previousSibling : t.lastChild;
    if (r && (r === i || r.nextSibling))
      for (; t.insertBefore(r.cloneNode(!0), n), !(r === i || !(r = r.nextSibling)); )
        ;
    else {
      lr.innerHTML = $i(
        s === "svg" ? `<svg>${e}</svg>` : s === "mathml" ? `<math>${e}</math>` : e
      );
      const l = lr.content;
      if (s === "svg" || s === "mathml") {
        const c = l.firstChild;
        for (; c.firstChild; )
          l.appendChild(c.firstChild);
        l.removeChild(c);
      }
      t.insertBefore(l, n);
    }
    return [
      // first
      o ? o.nextSibling : t.firstChild,
      // last
      n ? n.previousSibling : t.lastChild
    ];
  }
}, zl = /* @__PURE__ */ Symbol("_vtc");
function Jl(e, t, n) {
  const s = e[zl];
  s && (t = (t ? [t, ...s] : [...s]).join(" ")), t == null ? e.removeAttribute("class") : n ? e.setAttribute("class", t) : e.className = t;
}
const cr = /* @__PURE__ */ Symbol("_vod"), Gl = /* @__PURE__ */ Symbol("_vsh"), Yl = /* @__PURE__ */ Symbol(""), Xl = /(?:^|;)\s*display\s*:/;
function Zl(e, t, n) {
  const s = e.style, r = te(n);
  let i = !1;
  if (n && !r) {
    if (t)
      if (te(t))
        for (const o of t.split(";")) {
          const l = o.slice(0, o.indexOf(":")).trim();
          n[l] == null && $t(s, l, "");
        }
      else
        for (const o in t)
          n[o] == null && $t(s, o, "");
    for (const o in n) {
      o === "display" && (i = !0);
      const l = n[o];
      l != null ? ec(
        e,
        o,
        !te(t) && t ? t[o] : void 0,
        l
      ) || $t(s, o, l) : $t(s, o, "");
    }
  } else if (r) {
    if (t !== n) {
      const o = s[Yl];
      o && (n += ";" + o), s.cssText = n, i = Xl.test(n);
    }
  } else t && e.removeAttribute("style");
  cr in e && ((!r || t !== n) && (e[cr] = i ? s.display : ""), e[Gl] && (s.display = "none"));
}
const cn = /\s*!important$/;
function $t(e, t, n) {
  if (I(n))
    n.forEach((s) => $t(e, t, s));
  else if (n == null && (n = ""), t.startsWith("--"))
    cn.test(n) ? e.setProperty(t, n.replace(cn, ""), "important") : e.setProperty(t, n);
  else {
    const s = Ql(e, t);
    cn.test(n) ? e.setProperty(
      Qe(s),
      n.replace(cn, ""),
      "important"
    ) : e[s] = n;
  }
}
const fr = ["Webkit", "Moz", "ms"], Zn = {};
function Ql(e, t) {
  const n = Zn[t];
  if (n)
    return n;
  let s = Te(t);
  if (s !== "filter" && s in e)
    return Zn[t] = s;
  s = Er(s);
  for (let r = 0; r < fr.length; r++) {
    const i = fr[r] + s;
    if (i in e)
      return Zn[t] = i;
  }
  return t;
}
function ec(e, t, n, s) {
  return e.tagName === "TEXTAREA" && (t === "width" || t === "height") && te(s) && n === s;
}
const ur = "http://www.w3.org/1999/xlink";
function ar(e, t, n, s, r, i = Xi(t)) {
  s && t.startsWith("xlink:") ? n == null ? e.removeAttributeNS(ur, t.slice(6, t.length)) : e.setAttributeNS(ur, t, n) : n == null || i && !Ar(n) ? e.removeAttribute(t) : e.setAttribute(
    t,
    i ? "" : Ee(n) ? String(n) : n
  );
}
function dr(e, t, n, s, r) {
  if (t === "innerHTML" || t === "textContent") {
    n != null && (e[t] = t === "innerHTML" ? $i(n) : n);
    return;
  }
  const i = e.tagName;
  if (t === "value" && i !== "PROGRESS" && // custom elements may use _value internally
  !i.includes("-")) {
    const l = i === "OPTION" ? e.getAttribute("value") || "" : e.value, c = n == null ? (
      // #11647: value should be set as empty string for null and undefined,
      // but <input type="checkbox"> should be set as 'on'.
      e.type === "checkbox" ? "on" : ""
    ) : String(n);
    (l !== c || !("_value" in e)) && (e.value = c), n == null && e.removeAttribute(t), e._value = n;
    return;
  }
  let o = !1;
  if (n === "" || n == null) {
    const l = typeof e[t];
    l === "boolean" ? n = Ar(n) : n == null && l === "string" ? (n = "", o = !0) : l === "number" && (n = 0, o = !0);
  }
  try {
    e[t] = n;
  } catch {
  }
  o && e.removeAttribute(r || t);
}
function dt(e, t, n, s) {
  e.addEventListener(t, n, s);
}
function tc(e, t, n, s) {
  e.removeEventListener(t, n, s);
}
const pr = /* @__PURE__ */ Symbol("_vei");
function nc(e, t, n, s, r = null) {
  const i = e[pr] || (e[pr] = {}), o = i[t];
  if (s && o)
    o.value = s;
  else {
    const [l, c] = ic(t);
    if (s) {
      const a = i[t] = cc(
        s,
        r
      );
      dt(e, l, a, c);
    } else o && (tc(e, l, o, c), i[t] = void 0);
  }
}
const sc = /(Once|Passive|Capture)$/, rc = /^on:?(?:Once|Passive|Capture)$/;
function ic(e) {
  let t, n;
  for (; (n = e.match(sc)) && !rc.test(e); )
    t || (t = {}), e = e.slice(0, e.length - n[1].length), t[n[1].toLowerCase()] = !0;
  return [e[2] === ":" ? e.slice(3) : Qe(e.slice(2)), t];
}
let Qn = 0;
const oc = /* @__PURE__ */ Promise.resolve(), lc = () => Qn || (oc.then(() => Qn = 0), Qn = Date.now());
function cc(e, t) {
  const n = (s) => {
    if (!s._vts)
      s._vts = Date.now();
    else if (s._vts <= n.attached)
      return;
    const r = n.value;
    if (I(r)) {
      const i = s.stopImmediatePropagation;
      s.stopImmediatePropagation = () => {
        i.call(s), s._stopped = !0;
      };
      const o = r.slice(), l = [s];
      for (let c = 0; c < o.length && !s._stopped; c++) {
        const a = o[c];
        a && Fe(
          a,
          t,
          5,
          l
        );
      }
    } else
      Fe(
        r,
        t,
        5,
        [s]
      );
  };
  return n.value = e, n.attached = lc(), n;
}
const hr = (e) => e.charCodeAt(0) === 111 && e.charCodeAt(1) === 110 && // lowercase letter
e.charCodeAt(2) > 96 && e.charCodeAt(2) < 123, fc = (e, t, n, s, r, i) => {
  const o = r === "svg";
  t === "class" ? Jl(e, s, o) : t === "style" ? Zl(e, n, s) : Tn(t) ? En(t) || nc(e, t, n, s, i) : (t[0] === "." ? (t = t.slice(1), !0) : t[0] === "^" ? (t = t.slice(1), !1) : uc(e, t, s, o)) ? (dr(e, t, s), !e.tagName.includes("-") && (t === "value" || t === "checked" || t === "selected") && ar(e, t, s, o, i, t !== "value")) : /* #11081 force set props for possible async custom element */ e._isVueCE && // #12408 check if it's declared prop or it's async custom element
  (ac(e, t) || // @ts-expect-error _def is private
  e._def.__asyncLoader && (/[A-Z]/.test(t) || !te(s))) ? dr(e, Te(t), s, i, t) : (t === "true-value" ? e._trueValue = s : t === "false-value" && (e._falseValue = s), ar(e, t, s, o));
};
function uc(e, t, n, s) {
  if (s)
    return !!(t === "innerHTML" || t === "textContent" || t in e && hr(t) && V(n));
  if (t === "spellcheck" || t === "draggable" || t === "translate" || t === "autocorrect" || t === "sandbox" && e.tagName === "IFRAME" || t === "form" || t === "list" && e.tagName === "INPUT" || t === "type" && e.tagName === "TEXTAREA")
    return !1;
  if (t === "width" || t === "height") {
    const r = e.tagName;
    if (r === "IMG" || r === "VIDEO" || r === "CANVAS" || r === "SOURCE")
      return !1;
  }
  return hr(t) && te(n) ? !1 : t in e;
}
function ac(e, t) {
  const n = (
    // @ts-expect-error _def is private
    e._def.props
  );
  if (!n)
    return !1;
  const s = Te(t);
  return Array.isArray(n) ? n.some((r) => Te(r) === s) : Object.keys(n).some((r) => Te(r) === s);
}
const Sn = (e) => {
  const t = e.props["onUpdate:modelValue"] || !1;
  return I(t) ? (n) => an(t, n) : t;
};
function dc(e) {
  e.target.composing = !0;
}
function gr(e) {
  const t = e.target;
  t.composing && (t.composing = !1, t.dispatchEvent(new Event("input")));
}
const ht = /* @__PURE__ */ Symbol("_assign"), fn = /* @__PURE__ */ Symbol("_initialValue");
function es(e, t, n) {
  return t && (e = e.trim()), n && (e = Xt(e)), e;
}
const pn = {
  created(e, { modifiers: { lazy: t, trim: n, number: s } }, r) {
    e.parentNode && (e.type === "text" ? e[fn] = e.defaultValue.replace(/[\r\n]/g, "") : e.type === "textarea" && (e[fn] = e.defaultValue.replace(/\r\n?/g, `
`))), e[ht] = Sn(r);
    const i = s || r.props && r.props.type === "number";
    dt(e, t ? "change" : "input", (o) => {
      o.target.composing || e[ht](es(e.value, n, i));
    }), (n || i) && dt(e, "change", () => {
      e.value = es(e.value, n, i);
    }), t || (dt(e, "compositionstart", dc), dt(e, "compositionend", gr), dt(e, "change", gr));
  },
  // set value on mounted so it's after min/max for type="range"
  mounted(e, { value: t, modifiers: { trim: n, number: s } }) {
    const r = t ?? "", i = e[fn];
    delete e[fn], i !== void 0 && (e.type === "text" || e.type === "textarea") && e.value !== i ? e[ht](es(e.value, n, s)) : e.value = r;
  },
  beforeUpdate(e, { value: t, oldValue: n, modifiers: { lazy: s, trim: r, number: i } }, o) {
    if (e[ht] = Sn(o), e.composing) return;
    const l = (i || e.type === "number") && !/^0\d/.test(e.value) ? Xt(e.value) : e.value, c = t ?? "";
    if (l === c)
      return;
    const a = e.getRootNode();
    (a instanceof Document || a instanceof ShadowRoot) && a.activeElement === e && e.type !== "range" && (s && t === n || r && e.value.trim() === c) || (e.value = c);
  }
}, mr = {
  // <select multiple> value need to be deep traversed
  deep: !0,
  created(e, { value: t, modifiers: { number: n } }, s) {
    e._modelValue = t, dt(e, "change", () => {
      const r = Array.prototype.filter.call(e.options, (c) => c.selected).map(
        (c) => n ? Xt(Cn(c)) : Cn(c)
      ), i = e.multiple, o = i ? vt(e._modelValue) ? new Set(r) : r : r[0], l = e._pendingValue = [
        i,
        i ? I(o) ? r.slice() : r : o
      ];
      try {
        e[ht](o);
      } finally {
        jn(() => {
          e._pendingValue === l && (e._pendingValue = void 0);
        });
      }
    }), e[ht] = Sn(s);
  },
  // set value in mounted & updated because <select> relies on its children
  // <option>s.
  mounted(e, { value: t, modifiers: { number: n } }) {
    br(e, t, n);
  },
  beforeUpdate(e, { value: t }, n) {
    e._modelValue = t, e[ht] = Sn(n);
  },
  updated(e, { value: t, modifiers: { number: n } }) {
    const s = e._pendingValue;
    e._pendingValue = void 0, (!s || s[0] !== e.multiple || !pc(t, s[1], s[0])) && br(e, t, n);
  }
};
function pc(e, t, n) {
  if (!n || I(e)) return it(e, t);
  if (vt(e)) {
    if (e.size !== t.length) return !1;
    for (const s of t)
      if (!e.has(s)) return !1;
    return !0;
  }
  return !1;
}
function br(e, t, n = !1) {
  const s = e.multiple, r = I(t);
  if (!(s && !r && !vt(t))) {
    for (let i = 0, o = e.options.length; i < o; i++) {
      const l = e.options[i], c = Cn(l);
      if (s)
        if (r) {
          const a = typeof c;
          a === "string" || a === "number" ? l.selected = t.some((u) => String(u) === String(c)) : l.selected = eo(t, c) > -1;
        } else
          l.selected = t.has(c) || n && typeof c == "string" && t.has(Xt(c));
      else if (it(Cn(l), t)) {
        e.selectedIndex !== i && (e.selectedIndex = i);
        return;
      }
    }
    !s && e.selectedIndex !== -1 && (e.selectedIndex = -1);
  }
}
function Cn(e) {
  return "_value" in e ? e._value : e.value;
}
const hc = ["ctrl", "shift", "alt", "meta"], gc = {
  stop: (e) => e.stopPropagation(),
  prevent: (e) => e.preventDefault(),
  self: (e) => e.target !== e.currentTarget,
  ctrl: (e) => !e.ctrlKey,
  shift: (e) => !e.shiftKey,
  alt: (e) => !e.altKey,
  meta: (e) => !e.metaKey,
  left: (e) => "button" in e && e.button !== 0,
  middle: (e) => "button" in e && e.button !== 1,
  right: (e) => "button" in e && e.button !== 2,
  exact: (e, t) => hc.some((n) => e[`${n}Key`] && !t.includes(n))
}, ke = (e, t) => {
  if (!e) return e;
  const n = e._withMods || (e._withMods = {}), s = t.join(".");
  return n[s] || (n[s] = ((r, ...i) => {
    for (let o = 0; o < t.length; o++) {
      const l = gc[t[o]];
      if (l && l(r, t)) return;
    }
    return e(r, ...i);
  }));
}, mc = {
  esc: "escape",
  space: " ",
  up: "arrow-up",
  left: "arrow-left",
  right: "arrow-right",
  down: "arrow-down",
  delete: "backspace"
}, un = (e, t) => {
  const n = e._withKeys || (e._withKeys = {}), s = t.join("."), r = n[s];
  if (r) return r;
  const i = t.some((o) => o === "left" || o === "right");
  return n[s] = ((o) => {
    if (!("key" in o))
      return i ? e(o) : void 0;
    const l = Qe(o.key);
    if (t.some(
      (c) => c === l || mc[c] === l
    ))
      return e(o);
  });
}, bc = /* @__PURE__ */ le({ patchProp: fc }, ql);
let vr;
function vc() {
  return vr || (vr = El(bc));
}
const yc = ((...e) => {
  const t = vc().createApp(...e), { mount: n } = t;
  return t.mount = (s) => {
    const r = xc(s);
    if (!r) return;
    const i = t._component;
    !V(i) && !i.render && !i.template && (i.template = r.innerHTML), r.nodeType === 1 && (r.textContent = "");
    const o = n(r, !1, _c(r));
    return r instanceof Element && (r.removeAttribute("v-cloak"), r.setAttribute("data-v-app", "")), o;
  }, t;
});
function _c(e) {
  if (e instanceof SVGElement)
    return "svg";
  if (typeof MathMLElement == "function" && e instanceof MathMLElement)
    return "mathml";
}
function xc(e) {
  return te(e) ? document.querySelector(e) : e;
}
let ji;
const Kn = (e) => ji = e, Di = (
  /* istanbul ignore next */
  /* @__PURE__ */ Symbol()
);
function hs(e) {
  return e && typeof e == "object" && Object.prototype.toString.call(e) === "[object Object]" && typeof e.toJSON != "function";
}
var Bt;
(function(e) {
  e.direct = "direct", e.patchObject = "patch object", e.patchFunction = "patch function";
})(Bt || (Bt = {}));
function wc() {
  const e = Ir(!0), t = e.run(() => /* @__PURE__ */ fe({}));
  let n = [], s = [];
  const r = Es({
    install(i) {
      Kn(r), r._a = i, i.provide(Di, r), i.config.globalProperties.$pinia = r, s.forEach((o) => n.push(o)), s = [];
    },
    use(i) {
      return this._a ? n.push(i) : s.push(i), this;
    },
    _p: n,
    // it's actually undefined here
    // @ts-expect-error
    _a: null,
    _e: e,
    _s: /* @__PURE__ */ new Map(),
    state: t
  });
  return r;
}
const Vi = () => {
};
function yr(e, t, n, s = Vi) {
  e.add(t);
  const r = () => {
    e.delete(t) && s();
  };
  return !n && _s() && Rr(r), r;
}
function _t(e, ...t) {
  e.forEach((n) => {
    n(...t);
  });
}
const Sc = (e) => e(), _r = /* @__PURE__ */ Symbol(), ts = /* @__PURE__ */ Symbol();
function gs(e, t) {
  e instanceof Map && t instanceof Map ? t.forEach((n, s) => e.set(s, n)) : e instanceof Set && t instanceof Set && t.forEach(e.add, e);
  for (const n in t) {
    if (!t.hasOwnProperty(n))
      continue;
    const s = t[n], r = e[n];
    hs(r) && hs(s) && e.hasOwnProperty(n) && !/* @__PURE__ */ ee(s) && !/* @__PURE__ */ Ie(s) ? e[n] = gs(r, s) : e[n] = s;
  }
  return e;
}
const Cc = (
  /* istanbul ignore next */
  /* @__PURE__ */ Symbol()
);
function Tc(e) {
  return !hs(e) || !Object.prototype.hasOwnProperty.call(e, Cc);
}
const { assign: nt } = Object;
function Ec(e) {
  return !!(/* @__PURE__ */ ee(e) && e.effect);
}
function Oc(e, t, n, s) {
  const { state: r, actions: i, getters: o } = t, l = n.state.value[e];
  let c;
  function a() {
    l || (n.state.value[e] = r ? r() : {});
    const u = /* @__PURE__ */ Eo(n.state.value[e]);
    return nt(u, i, Object.keys(o || {}).reduce((p, y) => (p[y] = Es(Nn(() => {
      Kn(n);
      const C = n._s.get(e);
      return o[y].call(C, C);
    })), p), {}));
  }
  return c = Li(e, a, t, n, s, !0), c;
}
function Li(e, t, n = {}, s, r, i) {
  let o;
  const l = nt({ actions: {} }, n), c = { deep: !0 };
  let a, u, p = /* @__PURE__ */ new Set(), y = /* @__PURE__ */ new Set(), C;
  const T = s.state.value[e];
  !i && !T && (s.state.value[e] = {});
  let O;
  function $(N) {
    let K;
    a = u = !1, typeof N == "function" ? (N(s.state.value[e]), K = {
      type: Bt.patchFunction,
      storeId: e,
      events: C
    }) : (gs(s.state.value[e], N), K = {
      type: Bt.patchObject,
      payload: N,
      storeId: e,
      events: C
    });
    const se = O = /* @__PURE__ */ Symbol();
    jn().then(() => {
      O === se && (a = !0);
    }), u = !0, _t(p, K, s.state.value[e]);
  }
  const R = i ? function() {
    const { state: K } = n, se = K ? K() : {};
    this.$patch((Se) => {
      nt(Se, se);
    });
  } : (
    /* istanbul ignore next */
    Vi
  );
  function P() {
    o.stop(), p.clear(), y.clear(), s._s.delete(e);
  }
  const H = (N, K = "") => {
    if (_r in N)
      return N[ts] = K, N;
    const se = function() {
      Kn(s);
      const Se = Array.from(arguments), je = /* @__PURE__ */ new Set(), tt = /* @__PURE__ */ new Set();
      function Ot(U) {
        je.add(U);
      }
      function tn(U) {
        tt.add(U);
      }
      _t(y, {
        args: Se,
        name: se[ts],
        store: k,
        after: Ot,
        onError: tn
      });
      let ne;
      try {
        ne = N.apply(this && this.$id === e ? this : k, Se);
      } catch (U) {
        throw _t(tt, U), U;
      }
      return ne instanceof Promise ? ne.then((U) => (_t(je, U), U)).catch((U) => (_t(tt, U), Promise.reject(U))) : (_t(je, ne), ne);
    };
    return se[_r] = !0, se[ts] = K, se;
  }, L = {
    _p: s,
    // _s: scope,
    $id: e,
    $onAction: yr.bind(null, y),
    $patch: $,
    $reset: R,
    $subscribe(N, K = {}) {
      const se = yr(p, N, K.detached, () => Se()), Se = o.run(() => St(() => s.state.value[e], (je) => {
        (K.flush === "sync" ? u : a) && N({
          storeId: e,
          type: Bt.direct,
          events: C
        }, je);
      }, nt({}, c, K)));
      return se;
    },
    $dispose: P
  }, k = /* @__PURE__ */ Rn(L);
  s._s.set(e, k);
  const Q = (s._a && s._a.runWithContext || Sc)(() => s._e.run(() => (o = Ir()).run(() => t({ action: H }))));
  for (const N in Q) {
    const K = Q[N];
    if (/* @__PURE__ */ ee(K) && !Ec(K) || /* @__PURE__ */ Ie(K))
      i || (T && Tc(K) && (/* @__PURE__ */ ee(K) ? K.value = T[N] : gs(K, T[N])), s.state.value[e][N] = K);
    else if (typeof K == "function") {
      const se = H(K, N);
      Q[N] = se, l.actions[N] = K;
    }
  }
  return nt(k, Q), nt(/* @__PURE__ */ B(k), Q), Object.defineProperty(k, "$state", {
    get: () => s.state.value[e],
    set: (N) => {
      $((K) => {
        nt(K, N);
      });
    }
  }), s._p.forEach((N) => {
    nt(k, o.run(() => N({
      store: k,
      app: s._a,
      pinia: s,
      options: l
    })));
  }), T && i && n.hydrate && n.hydrate(k.$state, T), a = !0, u = !0, k;
}
// @__NO_SIDE_EFFECTS__
function Ac(e, t, n) {
  let s;
  const r = typeof t == "function";
  s = r ? n : t;
  function i(o, l) {
    const c = Ho();
    return o = // in test mode, ignore the argument provided as we can always retrieve a
    // pinia instance with getActivePinia()
    o || (c ? Lt(Di, null) : null), o && Kn(o), o = ji, o._s.has(e) || (r ? Li(e, t, s, o) : Oc(e, s, o)), o._s.get(e);
  }
  return i.$id = e, i;
}
const Mc = { class: "field-title" }, Pc = ["aria-pressed", "title"], Ic = {
  key: 0,
  class: "source-panel"
}, Rc = ["aria-label"], Fc = ["aria-label", "innerHTML"], $c = {
  key: 1,
  class: "rich-box"
}, jc = ["aria-label"], Dc = ["disabled", "aria-label", "title", "onClick"], Vc = ["disabled"], Lc = ["disabled"], Hc = ["contenteditable", "aria-label"], Nc = { key: 2 }, Kc = /* @__PURE__ */ si({
  __name: "HtmlField",
  props: /* @__PURE__ */ il({
    name: {},
    disabled: { type: Boolean },
    sanitize: { type: Function }
  }, {
    modelValue: { required: !0 },
    modelModifiers: {}
  }),
  emits: ["update:modelValue"],
  setup(e) {
    const t = e, n = pl(e, "modelValue"), s = /* @__PURE__ */ fe(!1), r = /* @__PURE__ */ fe(), i = /* @__PURE__ */ fe(), o = /* @__PURE__ */ fe(!1), l = Nn(() => t.sanitize(n.value)), c = [
      ["bold", "B", "加粗 (Ctrl+B)"],
      ["italic", "I", "斜体 (Ctrl+I)"],
      ["underline", "U", "下划线 (Ctrl+U)"],
      ["strikeThrough", "S", "删除线"],
      ["superscript", "x²", "上标"],
      ["subscript", "x₂", "下标"],
      ["insertUnorderedList", "• 列表", "无序列表"],
      ["removeFormat", "Tx", "清除格式"]
    ];
    let a = null;
    function u() {
      if (!r.value || s.value) return;
      const $ = l.value;
      r.value.innerHTML = $;
      const R = document.createElement("template");
      R.innerHTML = n.value, R.content.querySelectorAll("[style]").forEach((P) => {
        const H = P.style.cssText;
        H && P.setAttribute("style", H);
      }), o.value = $ !== R.innerHTML;
    }
    St([r, n], () => {
      (a !== n.value || !r.value?.matches(":focus")) && u(), a = null;
    }, { flush: "post" });
    function p() {
      !r.value || o.value || (a = r.value.innerHTML, n.value = a);
    }
    async function y() {
      t.disabled || (s.value = !s.value, await jn(), s.value ? i.value?.focus() : (u(), r.value?.focus()));
    }
    function C($, R) {
      t.disabled || o.value || !r.value || (r.value.focus(), document.execCommand($, !1, R), p());
    }
    function T($) {
      const R = $.clipboardData?.getData("text/html");
      R ? C("insertHTML", t.sanitize(R)) : C("insertText", $.clipboardData?.getData("text/plain") || "");
    }
    function O($) {
      ($.metaKey || $.ctrlKey) && $.shiftKey && $.key.toLowerCase() === "x" && ($.preventDefault(), y());
    }
    return ($, R) => (ue(), me("section", {
      class: "html-field",
      onKeydown: O
    }, [
      F("div", Mc, [
        F("strong", null, ie(e.name), 1),
        F("button", {
          type: "button",
          class: "code-mode",
          "aria-pressed": s.value,
          title: e.name + " · Ctrl+Shift+X",
          onClick: y
        }, ie(s.value ? "可视编辑" : "〈〉 HTML"), 9, Pc)
      ]),
      s.value ? (ue(), me("div", Ic, [
        wt(F("textarea", {
          ref_key: "code",
          ref: i,
          class: "source",
          "aria-label": e.name + " HTML",
          "onUpdate:modelValue": R[0] || (R[0] = (P) => n.value = P),
          rows: "5",
          spellcheck: "false",
          autocapitalize: "off",
          autocorrect: "off"
        }, null, 8, Rc), [
          [pn, n.value]
        ]),
        R[7] || (R[7] = F("div", { class: "preview-title" }, "实时预览", -1)),
        F("div", {
          class: "rich-content",
          "aria-label": e.name + " 预览",
          innerHTML: l.value
        }, null, 8, Fc)
      ])) : (ue(), me("div", $c, [
        F("div", {
          class: "format-tools",
          role: "toolbar",
          "aria-label": e.name + " 格式"
        }, [
          (ue(), me(pe, null, Rt(c, ([P, H, L]) => F("button", {
            key: P,
            class: Zt(P),
            type: "button",
            disabled: o.value,
            "aria-label": L,
            title: L,
            onMousedown: R[1] || (R[1] = ke(() => {
            }, ["prevent"])),
            onClick: (k) => C(P)
          }, ie(H), 43, Dc)), 64)),
          F("button", {
            type: "button",
            disabled: o.value,
            title: "红色文字",
            "aria-label": "红色文字",
            class: "red-text",
            onMousedown: R[2] || (R[2] = ke(() => {
            }, ["prevent"])),
            onClick: R[3] || (R[3] = (P) => C("foreColor", "#b91c1c"))
          }, "A", 40, Vc),
          F("button", {
            type: "button",
            disabled: o.value,
            title: "高亮",
            "aria-label": "高亮",
            onMousedown: R[4] || (R[4] = ke(() => {
            }, ["prevent"])),
            onClick: R[5] || (R[5] = (P) => C("hiliteColor", "#fef08a"))
          }, [...R[8] || (R[8] = [
            F("mark", null, "A", -1)
          ])], 40, Lc)
        ], 8, jc),
        F("div", {
          ref_key: "visual",
          ref: r,
          class: "rich-content",
          contenteditable: !e.disabled && !o.value,
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": e.name,
          onInput: p,
          onPaste: ke(T, ["prevent"]),
          onDrop: R[6] || (R[6] = ke(() => {
          }, ["prevent"]))
        }, null, 40, Hc)
      ])),
      o.value && !s.value ? (ue(), me("small", Nc, "此字段含未支持的标记。预览只读，请在 HTML 模式编辑以保留原文。")) : ds("", !0)
    ], 32));
  }
}), Hi = /* @__PURE__ */ Ac("card-browser", () => {
  const e = /* @__PURE__ */ fe({ q: "", deck_name: "", state: "", tag: "" }), t = /* @__PURE__ */ fe([]), n = /* @__PURE__ */ fe([]), s = /* @__PURE__ */ fe(), r = /* @__PURE__ */ fe({}), i = /* @__PURE__ */ fe(""), o = /* @__PURE__ */ fe(0), l = /* @__PURE__ */ fe(0), c = 40, a = /* @__PURE__ */ fe(!1), u = /* @__PURE__ */ fe(!1), p = /* @__PURE__ */ fe(""), y = Nn(() => !!s.value && (JSON.stringify(r.value) !== JSON.stringify(s.value.fields) || i.value !== s.value.tags.join(" ")));
  St(y, (P) => {
    P && p.value === "已保存" && (p.value = "");
  });
  const C = () => !u.value && (!y.value || confirm("放弃尚未保存的修改？"));
  function T(P) {
    s.value = P, r.value = { ...P?.fields }, i.value = P?.tags.join(" ") || "", p.value = "";
  }
  let O = 0;
  async function $(P, H = 0, L) {
    if (!C()) return;
    const k = ++O;
    a.value = !0, p.value = "";
    try {
      const D = await P("browseCards", { ...e.value, offset: H, limit: c });
      if (k !== O) return;
      t.value = D.cards, n.value = D.decks, o.value = D.total, l.value = H, T(D.cards.find((Q) => Q.id === L) || D.cards[0]);
    } catch (D) {
      O === k && (p.value = "读取失败，请重试。" + D.message);
    } finally {
      O === k && (a.value = !1);
    }
  }
  async function R(P) {
    const H = s.value;
    if (!(!H || !y.value || u.value || a.value)) {
      u.value = !0;
      try {
        const L = await P("updateCard", {
          card_id: H.id,
          expected_version: H.version,
          fields: r.value,
          tags: [...new Set(i.value.trim().split(/\s+/).filter(Boolean))]
        });
        t.value = t.value.map((k) => k.id === L.id ? L : !L.note_id || k.note_id !== L.note_id ? k : { ...k, fields: L.fields, tags: L.tags, version: k.version + 1 }), T(L), p.value = "已保存";
      } catch (L) {
        p.value = L.message + "，草稿已保留";
      } finally {
        u.value = !1;
      }
    }
  }
  return { query: e, cards: t, decks: n, selected: s, fields: r, tags: i, total: o, offset: l, limit: c, loading: a, saving: u, message: p, dirty: y, canLeave: C, select: T, load: $, save: R };
});
function kc(e) {
  const { Question: t, Front: n, ...s } = e.fields;
  return String(t || n || Object.values(s).find(Boolean) || "未命名卡片").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
const xr = { new: "新学", learning: "学习中", review: "复习", relearning: "重新学习" };
function Uc(e) {
  return e.state_name === "new" ? "未学习" : new Date(e.due_at).toLocaleDateString("zh-CN");
}
const Bc = ["value"], Wc = ["disabled"], qc = { class: "list" }, zc = ["aria-pressed", "onClick"], Jc = { key: 0 }, Gc = ["disabled"], Yc = ["disabled"], Xc = {
  key: 0,
  class: "editor"
}, Zc = { class: "fields" }, Qc = ["disabled"], ef = { role: "status" }, tf = ["disabled"], nf = ["disabled"], sf = /* @__PURE__ */ si({
  __name: "CardBrowser",
  props: {
    request: { type: Function },
    close: { type: Function },
    sanitize: { type: Function }
  },
  setup(e) {
    const t = e, n = Hi(), s = /* @__PURE__ */ fe(!1), r = (c = 0) => (s.value = !1, n.load(t.request, c));
    function i(c) {
      if (!(n.loading || n.saving)) {
        if (c.id !== n.selected?.id) {
          if (!n.canLeave()) return;
          n.select(c);
        }
        s.value = !0;
      }
    }
    function o(c) {
      const a = n.cards[n.cards.findIndex((u) => u.id === n.selected?.id) + c];
      a && i(a);
    }
    function l(c) {
      n.dirty && (c.preventDefault(), c.returnValue = !0);
    }
    return oi(() => {
      window.addEventListener("beforeunload", l), r();
    }), li(() => window.removeEventListener("beforeunload", l)), (c, a) => (ue(), me("section", {
      class: Zt(["cb", { editing: s.value }]),
      onKeydown: [
        a[16] || (a[16] = un(ke((u) => E(n).save(e.request), ["ctrl", "prevent"]), ["s"])),
        a[17] || (a[17] = un(ke((u) => E(n).save(e.request), ["meta", "prevent"]), ["s"]))
      ]
    }, [
      F("header", null, [
        a[18] || (a[18] = F("h2", null, "浏览卡片", -1)),
        F("span", null, "共 " + ie(E(n).total) + " 张", 1),
        F("button", {
          onClick: a[0] || (a[0] = //@ts-ignore
          (...u) => e.close && e.close(...u))
        }, "返回")
      ]),
      F("form", {
        onSubmit: a[7] || (a[7] = ke((u) => r(), ["prevent"]))
      }, [
        wt(F("input", {
          type: "search",
          "onUpdate:modelValue": a[1] || (a[1] = (u) => E(n).query.q = u),
          placeholder: "搜索问题、答案或标签",
          "aria-label": "搜索卡片"
        }, null, 512), [
          [
            pn,
            E(n).query.q,
            void 0,
            { trim: !0 }
          ]
        ]),
        wt(F("select", {
          "onUpdate:modelValue": a[2] || (a[2] = (u) => E(n).query.deck_name = u),
          "aria-label": "牌组",
          onChange: a[3] || (a[3] = (u) => r())
        }, [
          a[19] || (a[19] = F("option", { value: "" }, "全部牌组", -1)),
          (ue(!0), me(pe, null, Rt(E(n).decks, (u) => (ue(), me("option", {
            key: u.name
          }, ie(u.name), 1))), 128))
        ], 544), [
          [mr, E(n).query.deck_name]
        ]),
        wt(F("select", {
          "onUpdate:modelValue": a[4] || (a[4] = (u) => E(n).query.state = u),
          "aria-label": "状态",
          onChange: a[5] || (a[5] = (u) => r())
        }, [
          a[20] || (a[20] = F("option", { value: "" }, "全部状态", -1)),
          a[21] || (a[21] = F("option", { value: "due" }, "待处理", -1)),
          (ue(!0), me(pe, null, Rt(E(xr), (u, p) => (ue(), me("option", {
            key: p,
            value: p
          }, ie(u), 9, Bc))), 128))
        ], 544), [
          [mr, E(n).query.state]
        ]),
        wt(F("input", {
          "onUpdate:modelValue": a[6] || (a[6] = (u) => E(n).query.tag = u),
          placeholder: "精确标签",
          "aria-label": "精确标签"
        }, null, 512), [
          [
            pn,
            E(n).query.tag,
            void 0,
            { trim: !0 }
          ]
        ]),
        F("button", {
          class: "accent",
          disabled: E(n).saving
        }, "搜索", 8, Wc)
      ], 32),
      F("main", null, [
        F("section", qc, [
          F("div", {
            class: "rows",
            onKeydown: [
              a[8] || (a[8] = un(ke((u) => o(1), ["prevent"]), ["down"])),
              a[9] || (a[9] = un(ke((u) => o(-1), ["prevent"]), ["up"]))
            ]
          }, [
            a[22] || (a[22] = F("div", { class: "row heading" }, [
              F("span", null, "正面"),
              F("span", null, "状态"),
              F("span", null, "到期日")
            ], -1)),
            (ue(!0), me(pe, null, Rt(E(n).cards, (u) => (ue(), me("button", {
              key: u.id,
              class: "row",
              "aria-pressed": u.id === E(n).selected?.id,
              onClick: (p) => i(u)
            }, [
              F("span", null, [
                as(ie(E(kc)(u)), 1),
                F("small", null, ie(u.deck_name), 1)
              ]),
              F("span", null, ie(E(xr)[u.state_name]), 1),
              F("span", null, ie(E(Uc)(u)), 1)
            ], 8, zc))), 128)),
            E(n).cards.length ? ds("", !0) : (ue(), me("p", Jc, ie(E(n).loading ? "读取中…" : E(n).message || "没有符合条件的卡片"), 1))
          ], 32),
          F("footer", null, [
            F("button", {
              disabled: !E(n).offset || E(n).loading,
              onClick: a[10] || (a[10] = (u) => r(E(n).offset - E(n).limit))
            }, "上一页", 8, Gc),
            F("span", null, ie(E(n).total ? E(n).offset + 1 : 0) + " – " + ie(E(n).offset + E(n).cards.length) + " / " + ie(E(n).total), 1),
            F("button", {
              disabled: E(n).offset + E(n).limit >= E(n).total || E(n).loading,
              onClick: a[11] || (a[11] = (u) => r(E(n).offset + E(n).limit))
            }, "下一页", 8, Yc)
          ])
        ]),
        E(n).selected ? (ue(), me("section", Xc, [
          F("div", Zc, [
            F("button", {
              class: "back",
              onClick: a[12] || (a[12] = (u) => s.value = !1)
            }, "返回列表"),
            a[24] || (a[24] = F("h3", null, "编辑笔记", -1)),
            F("p", null, ie(E(n).selected.deck_name) + " · 复习 " + ie(E(n).selected.reps) + " 次 · 遗忘 " + ie(E(n).selected.lapses) + " 次", 1),
            F("fieldset", {
              disabled: E(n).loading || E(n).saving
            }, [
              (ue(!0), me(pe, null, Rt(E(n).fields, (u, p) => (ue(), Ai(Kc, {
                key: E(n).selected.id + ":" + p,
                name: String(p),
                sanitize: e.sanitize,
                disabled: E(n).loading || E(n).saving,
                modelValue: E(n).fields[p],
                "onUpdate:modelValue": (y) => E(n).fields[p] = y
              }, null, 8, ["name", "sanitize", "disabled", "modelValue", "onUpdate:modelValue"]))), 128)),
              F("label", null, [
                a[23] || (a[23] = as("标签（空格分隔）", -1)),
                wt(F("input", {
                  "onUpdate:modelValue": a[13] || (a[13] = (u) => E(n).tags = u)
                }, null, 512), [
                  [pn, E(n).tags]
                ])
              ])
            ], 8, Qc)
          ]),
          F("footer", null, [
            F("span", ef, ie(E(n).message || (E(n).dirty ? "未保存" : "")), 1),
            F("button", {
              onClick: a[14] || (a[14] = (u) => E(n).load(e.request, E(n).offset, E(n).selected.id)),
              disabled: E(n).saving
            }, "重新加载", 8, tf),
            F("button", {
              class: "accent",
              onClick: a[15] || (a[15] = (u) => E(n).save(e.request)),
              disabled: !E(n).dirty || E(n).loading || E(n).saving
            }, ie(E(n).saving ? "保存中" : "保存"), 9, nf)
          ])
        ])) : ds("", !0)
      ])
    ], 34));
  }
}), rf = "#review-browser{width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;border:none;background:var(--surface);color:var(--text)}.cb{font-size:14px;height:100%;display:flex;flex-direction:column}.cb :is(header,form,footer){display:flex;align-items:center;gap:12px;padding:14px 24px;border-bottom:1px solid var(--border)}.cb h2{font-size:20px;margin:0}.cb h3{font-size:17px;margin:0 0 6px}.cb header span{margin-right:auto}.cb :is(input,select,textarea,button){min-width:0;font:inherit;padding:9px 12px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:inherit}.cb button{cursor:pointer;white-space:nowrap}.cb button:disabled{opacity:.55;cursor:default}.cb button.accent{background:var(--primary);border-color:var(--primary);color:#fff}.cb :is(input,textarea,select):focus{outline:2px solid var(--primary);outline-offset:1px}.cb form input:first-child{flex:1}.cb form select{max-width:25%}.cb main{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(340px,1fr);flex:1;min-height:0}.cb :is(.list,.editor){display:flex;flex-direction:column;min-height:0}.cb .editor{border-left:1px solid var(--border)}.cb :is(.rows,.fields){flex:1;overflow:auto;overscroll-behavior:contain}.cb .fields{padding:24px}.cb :is(p,small,footer span,header span){color:var(--text2);font-size:13px;overflow-wrap:anywhere}.cb .rows p{padding:22px}.cb .fields p{margin:0 0 24px}.cb .row{display:grid;grid-template-columns:minmax(0,1fr) 64px 94px;gap:12px;align-items:center;text-align:left;width:100%;border:0;border-radius:0;border-bottom:1px solid var(--border);padding:13px 22px}.cb .row span,.cb .row small{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.cb .row small{margin-top:4px;font-size:12px}.cb .row span:not(:first-child){color:var(--text2);font-size:13px}.cb .row.heading{position:sticky;top:0;background:var(--bg);color:var(--text2);font-size:13px}.cb .row:hover,.cb .row[aria-pressed=true]{background:color-mix(in srgb,var(--primary) 8%,var(--surface))}.cb .row[aria-pressed=true]{box-shadow:inset 3px 0 var(--primary);color:var(--primary)}.cb fieldset{margin:0;padding:0;border:0;min-width:0}.cb label{display:block;font-weight:600;margin-bottom:18px}.cb label :is(input,textarea){margin-top:7px;display:block;width:100%;box-sizing:border-box;line-height:1.65;font-weight:400;font-size:15px;resize:vertical}.cb footer{border-bottom:0;border-top:1px solid var(--border);padding:12px 20px;justify-content:space-between}.cb .editor footer span{margin-right:auto}.cb .back{display:none}@media(max-width:800px){.cb main{grid-template-columns:100%}.cb:not(.editing) .editor,.cb.editing :is(.list,form){display:none}.cb .back{display:block;margin-bottom:16px}.cb :is(form,header,footer,.fields){padding:12px;gap:6px}.cb form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.cb form input:first-child{grid-column:1 / 3}.cb form button{grid-row:1;grid-column:3}.cb form select{max-width:none;padding-inline:6px}.cb .row{padding:12px;grid-template-columns:minmax(0,1fr) 54px 80px;gap:6px}}.cb .html-field{margin:0 0 16px}.cb .field-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:5px}.cb .code-mode{font-size:12px;font-weight:600;padding:5px 8px;color:var(--primary);border:none}.cb .code-mode:hover,.cb .code-mode[aria-pressed=true]{background:var(--primary-bg)}.cb .rich-box{border:1px solid var(--border);border-radius:9px;overflow:hidden}.cb .rich-box:focus-within{border-color:var(--primary)}.cb .format-tools{display:flex;gap:2px;padding:4px 6px;overflow-x:auto;background:var(--bg);border-bottom:1px solid var(--border)}.cb .format-tools button{padding:3px 6px;min-width:26px;min-height:26px;font-size:13px;background:transparent;border:none;border-radius:4px}.cb .format-tools button:hover{color:var(--primary);background:var(--surface)}.cb .bold{font-weight:800}.cb .italic{font-style:italic}.cb .underline{text-decoration:underline}.cb .strikeThrough{text-decoration:line-through}.cb .format-tools .red-text{color:#b91c1c;font-weight:700}.cb .rich-content{outline:none;padding:10px 12px;min-height:62px;max-height:45vh;overflow:auto;line-height:1.6;font-size:16px;overflow-wrap:anywhere;white-space:pre-wrap}.cb .rich-content p{margin:0;font:inherit;color:inherit}.cb .rich-content :is(ul,ol){padding-inline-start:24px}.cb .source-panel{border:1px solid var(--border);border-radius:9px;overflow:hidden}.cb .source-panel:focus-within{border-color:var(--primary)}.cb .preview-title{background:var(--bg);border-block:1px solid var(--border);color:var(--text2);font-size:12px;padding:5px 12px}.cb .source{display:block;font:14px/1.6 Consolas,monospace;width:100%;resize:vertical;box-sizing:border-box;border:none;border-radius:0}.cb .source:focus{outline:none}.cb .rich-content :is(th,td){border:1px solid var(--border);padding:4px 8px}.cb .rich-content table{border-collapse:collapse}.cb .html-field small{display:block;margin-top:5px}.cb .rich-content .quiz-option{display:flex;gap:10px;margin-block:4px}.cb .rich-content .letter{font-weight:700}@media(max-width:480px){.cb .format-tools button{padding-inline:4px}}";
function lf(e, t, n) {
  const s = wc(), r = () => {
    Hi(s).canLeave() && e.close();
  };
  e.oncancel = (l) => {
    l.preventDefault(), r();
  };
  const i = yc(sf, { request: t, close: r, sanitize: n }), o = document.createElement("style");
  return o.textContent = rf, i.use(s).mount(e), e.prepend(o), () => i.unmount();
}
export {
  lf as mount
};
