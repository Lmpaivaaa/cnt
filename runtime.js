// Mini-runtime no navegador que imita a parte da API de scripts do Construct 3 usada pelo Dr. Zero.
(function () {
	"use strict";
	const W = 1280, H = 720;
	const OBJ = window.DRZERO_OBJETOS;
	const canvas = document.getElementById("tela");
	const ctx = canvas.getContext("2d");
	const imgs = {};
	const tintCache = new Map();
	let starters = [];
	window.runOnStartup = f => starters.push(f);

	// ---------------- camadas ----------------
	class Layer {
		constructor(name) { this.name = name; this.list = []; this.sx = W / 2; this.sy = H / 2; }
		scrollTo(x, y) { this.sx = x; this.sy = y; }
		cssPxToLayer(cx, cy) {
			const r = canvas.getBoundingClientRect();
			return [(cx - r.left) / r.width * W, (cy - r.top) / r.height * H];
		}
	}
	const layers = { Fundo: new Layer("Fundo"), Mundo: new Layer("Mundo"), HUD: new Layer("HUD") };
	const ordem = [layers.Fundo, layers.Mundo, layers.HUD];

	// ---------------- instancias ----------------
	class Inst {
		constructor(type, layer, x, y) {
			this.type = type; this.def = OBJ[type]; this._layer = layer; this.x = x; this.y = y;
			this.angleDegrees = 0; this.opacity = 1; this.colorRgb = [1, 1, 1]; this.isVisible = true; this._dead = false;
			this.width = 10; this.height = 10;
			if (this.def.plugin === "Sprite") {
				const first = Object.keys(this.def.anims)[0];
				this._setAnim(first);
				const f = this.def.anims[first].frames[0]; this.width = f.w; this.height = f.h;
			} else {
				this.text = ""; this.fontFace = "Arial"; this.isBold = false; this.sizePt = 12; this.fontColor = [1, 1, 1];
				this.horizontalAlign = "left"; this.verticalAlign = "top"; this.wordWrapMode = "word"; this._tw = null;
			}
			layer.list.push(this);
		}
		get layer() { return this._layer; }
		_setAnim(name) { this.animationName = name; this._anim = this.def.anims[name]; this._frame = 0; this._t = 0; this._done = false; }
		setAnimation(name) {
			if (!this.def.anims || !this.def.anims[name]) throw new Error("animacao inexistente: " + this.type + "." + name);
			this._setAnim(name);
		}
		setSize(w, h) { this.width = w; this.height = h; }
		setPosition(x, y) { this.x = x; this.y = y; }
		destroy() {
			if (this._dead) return; this._dead = true;
			const L = this._layer.list, k = L.indexOf(this); if (k >= 0) L.splice(k, 1);
		}
		moveToTop() { const L = this._layer.list, k = L.indexOf(this); if (k >= 0) { L.splice(k, 1); L.push(this); } }
		moveToBottom() { const L = this._layer.list, k = L.indexOf(this); if (k >= 0) { L.splice(k, 1); L.unshift(this); } }
		get text() { return this._text; }
		set text(v) { this._text = v == null ? "" : String(v); this._tw = null; }
		typewriterText(s, dur) { this.text = s; this._tw = { full: this._text, t: 0, dur: Math.max(0.01, dur || 1) }; }
		_step(dt) {
			if (this._anim && !this._done && this._anim.frames.length > 1 && this._anim.speed > 0) {
				this._t += dt;
				const per = 1 / this._anim.speed;
				while (this._t >= per) {
					this._t -= per; this._frame++;
					if (this._frame >= this._anim.frames.length) {
						if (this._anim.loop) this._frame = this._anim.repeatTo || 0;
						else { this._frame = this._anim.frames.length - 1; this._done = true; break; }
					}
				}
			}
			if (this._tw) { this._tw.t += dt; if (this._tw.t >= this._tw.dur) this._tw = null; }
		}
	}

	function tinted(img, rgb) {
		if (rgb[0] === 1 && rgb[1] === 1 && rgb[2] === 1) return img;
		const key = img.src + "|" + rgb.map(v => Math.round(v * 40)).join(",");
		let c = tintCache.get(key);
		if (!c) {
			c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
			const g = c.getContext("2d");
			g.drawImage(img, 0, 0);
			g.globalCompositeOperation = "multiply";
			g.fillStyle = "rgb(" + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",") + ")";
			g.fillRect(0, 0, c.width, c.height);
			g.globalCompositeOperation = "destination-in";
			g.drawImage(img, 0, 0);
			if (tintCache.size > 400) tintCache.clear();
			tintCache.set(key, c);
		}
		return c;
	}
	function cor(rgb) { return "rgb(" + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",") + ")"; }

	function drawSprite(i) {
		const f = i._anim.frames[i._frame];
		const img = imgs[f.src]; if (!img) return;
		ctx.save();
		ctx.globalAlpha = Math.max(0, Math.min(1, i.opacity));
		ctx.translate(i.x, i.y);
		if (i.angleDegrees) ctx.rotate(i.angleDegrees * Math.PI / 180);
		const w = i.width, h = i.height;
		ctx.scale(w < 0 ? -1 : 1, h < 0 ? -1 : 1);
		const aw = Math.abs(w), ah = Math.abs(h);
		const ox = f.ox * aw, oy = f.oy * ah;
		if (i.type === "Px") { ctx.fillStyle = cor(i.colorRgb); ctx.fillRect(-ox, -oy, aw, ah); }
		else ctx.drawImage(tinted(img, i.colorRgb), -ox, -oy, aw, ah);
		ctx.restore();
	}

	const wrapCache = new Map();
	function linhas(texto, font, maxw) {
		const key = font + "|" + maxw + "|" + texto;
		let r = wrapCache.get(key); if (r) return r;
		ctx.font = font; r = [];
		for (const par of String(texto).split("\n")) {
			const words = par.split(" "); let cur = "";
			for (const wd of words) {
				const t = cur ? cur + " " + wd : wd;
				if (ctx.measureText(t).width > maxw && cur) { r.push(cur); cur = wd; } else cur = t;
			}
			r.push(cur);
		}
		if (wrapCache.size > 2000) wrapCache.clear();
		wrapCache.set(key, r); return r;
	}
	function drawText(i) {
		if (!i.text) return;
		const px = i.sizePt * 4 / 3;
		const font = (i.isBold ? "bold " : "") + px + "px " + (i.fontFace || "Arial") + ", Arial, sans-serif";
		let s = i.text;
		if (i._tw) s = i._tw.full.slice(0, Math.floor(i._tw.full.length * Math.min(1, i._tw.t / i._tw.dur)));
		const ls = linhas(s, font, Math.abs(i.width));
		const lh = px * 1.18, total = ls.length * lh;
		let y = i.y;
		if (i.verticalAlign === "center") y = i.y + (i.height - total) / 2;
		else if (i.verticalAlign === "bottom") y = i.y + i.height - total;
		ctx.save();
		ctx.globalAlpha = Math.max(0, Math.min(1, i.opacity));
		ctx.font = font; ctx.fillStyle = cor(i.fontColor || [1, 1, 1]); ctx.textBaseline = "top";
		ctx.textAlign = i.horizontalAlign === "center" ? "center" : i.horizontalAlign === "right" ? "right" : "left";
		const x = i.horizontalAlign === "center" ? i.x + i.width / 2 : i.horizontalAlign === "right" ? i.x + i.width : i.x;
		for (const l of ls) { ctx.fillText(l, x, y + px * 0.08); y += lh; }
		ctx.restore();
	}

	function render() {
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
		for (const L of ordem) {
			ctx.setTransform(1, 0, 0, 1, Math.round(W / 2 - L.sx), Math.round(H / 2 - L.sy));
			for (const i of L.list) {
				if (!i.isVisible || i._dead || i.opacity <= 0) continue;
				if (i.def.plugin === "Sprite") drawSprite(i); else drawText(i);
			}
		}
	}

	// ---------------- runtime ----------------
	const handlers = {};
	const rt = {
		dt: 1 / 60,
		objects: {},
		layout: { getLayer: n => layers[n] || null },
		assets: {
			getMediaFileUrl: async n => "jogo/media/" + n,
			getProjectFileUrl: async n => "jogo/media/" + n
		},
		addEventListener(ev, f) { (handlers[ev] = handlers[ev] || []).push(f); },
		sortZOrder(arr, cmp) {
			// reordena as instancias dentro das mesmas posicoes da camada
			const porCamada = new Map();
			for (const i of arr) { if (i._dead) continue; if (!porCamada.has(i._layer)) porCamada.set(i._layer, []); porCamada.get(i._layer).push(i); }
			for (const [L, its] of porCamada) {
				const pos = its.map(i => L.list.indexOf(i)).filter(k => k >= 0).sort((a, b) => a - b);
				const ord = its.slice().sort(cmp);
				pos.forEach((p, k) => { L.list[p] = ord[k]; });
			}
		}
	};
	for (const t of Object.keys(OBJ)) rt.objects[t] = {
		createInstance: (layerName, x, y) => new Inst(t, layers[layerName], x, y),
		getAllInstances: () => []
	};
	const emit = (ev, e) => { for (const f of handlers[ev] || []) f(e); };

	// entrada
	window.addEventListener("keydown", e => {
		if (["Tab", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
		emit("keydown", e);
	});
	window.addEventListener("keyup", e => emit("keyup", e));
	canvas.addEventListener("pointermove", e => emit("pointermove", e));
	canvas.addEventListener("pointerdown", e => { canvas.focus(); emit("pointerdown", e); });
	window.addEventListener("pointerup", e => emit("pointerup", e));
	canvas.addEventListener("contextmenu", e => e.preventDefault());

	// carrega as imagens e comeca
	async function iniciar() {
		const fontes = new Set();
		for (const t of Object.values(OBJ)) if (t.anims) for (const a of Object.values(t.anims)) for (const f of a.frames) fontes.add(f.src);
		const barra = document.getElementById("carregando-barra");
		let ok = 0;
		await Promise.all([...fontes].map(src => new Promise(res => {
			const im = new Image();
			im.onload = im.onerror = () => { ok++; if (barra) barra.style.width = (100 * ok / fontes.size) + "%"; res(); };
			im.src = (window.DRZERO_IMAGENS && window.DRZERO_IMAGENS[src]) || ("jogo/img/" + src); imgs[src] = im;
		})));
		document.getElementById("carregando").style.display = "none";
		for (const f of starters) await f(rt);
		emit("beforeprojectstart");
		let last = performance.now();
		const loop = now => {
			rt.dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
			for (const L of ordem) for (const i of L.list.slice()) if (i.def.plugin === "Sprite" || i._tw) i._step(rt.dt);
			emit("tick");
			render();
			requestAnimationFrame(loop);
		};
		requestAnimationFrame(loop);
	}
	window.addEventListener("load", iniciar);
})();
