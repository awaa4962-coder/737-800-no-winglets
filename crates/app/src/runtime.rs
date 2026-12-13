use crate::camera::Camera;
#[cfg(all(feature = "aircraft", target_arch = "wasm32"))]
mod bays;
#[cfg(feature = "aircraft")]
mod contact;
mod recover;
mod settle;
pub use recover::{context_lost, context_restored};
#[cfg(feature = "aircraft")]
mod controls;
#[cfg(feature = "aircraft")]
mod detail;
mod flow_lesson;
#[cfg(feature = "aircraft")]
mod outline;
#[cfg(feature = "aircraft")]
mod stand;
mod tags;
use contracts::{multiply, translation, Mat4, Part, Side, IDENTITY};
#[cfg(feature = "aircraft")]
pub use detail::{detail_alloc, detail_done};
use gfx::{Draw, Frame, Renderer, Shadow};
#[cfg(feature = "aircraft")]
pub use stand::{asset_alloc, asset_done};
use std::cell::RefCell;

thread_local! {static APP:RefCell<Option<Runtime>>=const{RefCell::new(None)};}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Group {
    Base,
    Accessories,
    #[cfg(feature = "aircraft")]
    Hangar,
    #[cfg(feature = "aircraft")]
    Deck,
    #[cfg(feature = "aircraft")]
    Interior(usize),
    #[cfg(feature = "aircraft")]
    Safety,
}
struct Assembly {
    scene: scene::Scene,
    parts: Vec<Part>,
    template: Vec<Draw>,
    latched: Vec<(Draw, bool, bool)>,
    engine: Option<Side>,
    install: Mat4,
    detailed: bool,
    group: Group,
}
impl Assembly {
    fn upload(
        renderer: &mut Renderer,
        parts: Vec<Part>,
        engine: Option<Side>,
        standalone: bool,
        detailed: bool,
    ) -> Result<Self, String> {
        #[cfg(feature = "aircraft")]
        let parts = if let Some(side) = engine.filter(|_| !standalone) {
            service::engine_hatches(parts, side)
        } else {
            parts
        };
        Self::upload_group(renderer, parts, engine, standalone, detailed, Group::Base)
    }
    fn upload_group(
        renderer: &mut Renderer,
        parts: Vec<Part>,
        engine: Option<Side>,
        standalone: bool,
        detailed: bool,
        group: Group,
    ) -> Result<Self, String> {
        #[cfg(feature = "aircraft")]
        let shade = if matches!(group, Group::Interior(_)) {
            contact::Occlusion::build(&parts)
        } else {
            None
        };
        let mut template: Vec<Draw> = Vec::with_capacity(parts.len());
        for p in &parts {
            #[cfg(feature = "aircraft")]
            let tint = shade.as_ref().map_or_else(Vec::new, |a| a.colors(p));
            #[cfg(not(feature = "aircraft"))]
            let tint = Vec::new();
            let key = match renderer.upload_streams(
                &p.mesh,
                &tint,
                &[],
                gfx::Primitive::Triangles,
                false,
            ) {
                Ok(key) => key,
                Err(e) => {
                    for d in template {
                        renderer.remove(d.mesh);
                    }
                    return Err(format!("{}: {e}", p.id));
                }
            };
            let mut d = Draw::from_part(key, p);
            if matches!(
                p.id.as_str(),
                "wheel-well-liner" | "gear/wells/frame/primer"
            ) {
                d.material.shading = gfx::Shading::WellPrimer;
            } else if p.id.starts_with("gear/wells/")
                || p.id.contains("/brace-")
                || p.id.contains("/drag-")
            {
                d.material.shading = if p.id.ends_with("braid") {
                    gfx::Shading::Woven
                } else if d.material.metalness >= 0.48 {
                    gfx::Shading::Brushed
                } else {
                    gfx::Shading::Moulded
                };
            }
            if p.id.starts_with("wing-mark/") {
                d.cast_shadow = false;
            }
            if p.id == "ground" {
                d.material = gfx::Material::shadow_ground();
                d.cast_shadow = false
            }
            if engine.is_some() {
                let id = p.id.as_str();
                if !(id.starts_with("rotor/")
                    || id.starts_with("high/")
                    || id.starts_with("casing/core-")
                    || id.starts_with("casing/combustor-")
                    || id.starts_with("casing/link/")
                    || matches!(
                        id,
                        "core/exhaust-plug"
                            | "casing/stators"
                            | "casing/fan-outlet-guides"
                            | "casing/inlet-liner"
                            | "casing/bypass-fwd"
                            | "casing/inlet-aft-bulkhead"
                            | "casing/nozzle-liner"
                            | "casing/primary-nozzle"
                    ))
                {
                    d.material.face = gfx::Face::Both;
                }
                d.cast_shadow = id.starts_with("reverse/sleeve")
                    || id.starts_with("casing/fan-cowl")
                    || matches!(
                        id,
                        "casing/fixed-crown"
                            | "casing/primary-nozzle"
                            | "casing/rolled-lip"
                            | "core/exhaust-plug"
                    );
            } else {
                d.cast_shadow &= !(p.id.starts_with("gear/")
                    && !p.id.ends_with("/tire")
                    && !p.id.ends_with("/alloy")
                    || p.id.contains("windows")
                    || p.id.contains("frames")
                    || p.id.starts_with("wing-etch/"));
            }
            // A change in batching must not change which side of the sheet is rendered.
            if crate::closed::member(&p.id) {
                d.material.face = gfx::Face::Both;
            }
            template.push(d);
        }
        let install = match engine {
            Some(side) if !standalone => translation(side.install([0.; 3])),
            _ => IDENTITY,
        };
        let scene = scene::Scene::new(&parts);
        let latched = crate::closed::upload(renderer, &parts)?;
        Ok(Self {
            scene,
            parts,
            template,
            engine,
            install,
            detailed,
            latched,
            group,
        })
    }
    // Classify on mount, outside the per-frame draw loop. Never replace
    // atlas, transparent pane or emissive signal materials.
    fn inspection_finishes(&mut self) {
        for (part, draw) in self.parts.iter().zip(&mut self.template) {
            let m = &mut draw.material;
            if m.transparent || part.id.ends_with("/stencil") || part.id.ends_with("/placards") {
                continue;
            }
            m.shading = if part.id.ends_with("/primer")
                || part.id.ends_with("/zinc")
                || part.id.ends_with("/back-rib")
            {
                gfx::Shading::WellPrimer
            } else if part.id.contains("foil")
                || part.id.contains("blanket")
                || part.id.contains("insulation")
                || (part.id.starts_with("core-cowl/leaf/") && part.id.ends_with("/7"))
            {
                gfx::Shading::Insulated
            } else if m.metalness >= 0.5 {
                gfx::Shading::Brushed
            } else if m.roughness >= 0.8 && !part.id.contains("rubber") {
                gfx::Shading::Woven
            } else {
                gfx::Shading::Moulded
            };
        }
    }
    fn selected(&self, cut: Option<Side>, standalone: bool) -> bool {
        self.group == Group::Accessories
            || self.engine.is_none()
            || standalone
            || self.detailed == (self.engine == cut)
    }
}
fn finish(id: &str, accessories: bool) -> Option<paint::Finish> {
    use paint::Finish::*;
    let suffix = id.rsplit('/').next()?;
    // Accessory kits share the eight draw classes in powerplant::accessories.
    // Restrict numeric keys to the kit, never rotor stages or section caps.
    if accessories {
        return match suffix {
            "0" => Some(Cast),
            "1" | "3" => Some(Brushed),
            "2" => Some(Conduit),
            "4" | "5" => Some(Anodized),
            "6" => Some(Primer),
            "7" => Some(Foil),
            _ => None,
        };
    }
    if id.contains("/brake-wear-pin/") {
        return Some(Brushed);
    }
    match suffix {
        "tire" | "rubber" | "wheel-chocks" | "safety-base" => Some(Ribbed),
        "carbon" => Some(Carbon),
        "brake-hose" | "braid" => Some(Braid),
        "alloy" | "cast" | "gear-control" => Some(Cast),
        "piston"
        | "steel"
        | "hardware"
        | "brushed"
        | "rolled-lip"
        | "hydraulic-lines"
        | "hydraulic-reservoir"
        | "wheel-well-ribs"
        | "brake-guide"
        | "metal"
        | "downlock-pin"
        | "steering-bypass-pin" => Some(Brushed),
        "pitot-cover" => Some(Canvas),
        "cloth" => Some(Streamer),
        "safety-reflector" => Some(Prism),
        "foil" => Some(Foil),
        "conduit" | "wheel-well-hoses" => Some(Conduit),
        "primer" | "wheel-well-liner" => Some(Primer),
        "anodized" => Some(Anodized),
        _ => None,
    }
}
#[test]
fn merged_accessories_keep_materials() {
    for side in [Side::Left, Side::Right] {
        let mut found = std::collections::BTreeSet::new();
        for p in powerplant::accessories::build(side) {
            if let Some(surface) = finish(&p.id, true) {
                found.insert(surface);
            }
        }
        for style in [
            paint::Finish::Cast,
            paint::Finish::Brushed,
            paint::Finish::Primer,
            paint::Finish::Foil,
            paint::Finish::Anodized,
            paint::Finish::Conduit,
        ] {
            assert!(found.contains(&style), "{side:?} missing {style:?}");
        }
    }
    assert!(finish("section-cap/0", false).is_none());
}
pub(crate) use mechanisms::Ramp;
use mechanisms::{Interlock, Mode};
struct Runtime {
    renderer: Renderer,
    camera: Camera,
    // Camera, UI and gestures stay in native pixels. Only the final
    // viewport and GPU detail policy use this larger drawing buffer.
    supersampled: Option<[u32; 2]>,
    standalone: bool,
    models: Vec<Assembly>,
    draws: Vec<Draw>,
    clock: f64,
    last: Option<f64>,
    revision: u64,
    settle: settle::Settle,
    tags: tags::Tags,
    flow_lesson: flow_lesson::FlowLesson,
    #[cfg(feature = "aircraft")]
    controls: controls::Controls,
    #[cfg(feature = "aircraft")]
    wing: gfx::TextureId,
    #[cfg(feature = "aircraft")]
    stencil: Option<(gfx::TextureId, [u32; 3])>,
    #[cfg(feature = "aircraft")]
    deck: bool,
    #[cfg(feature = "aircraft")]
    outline: outline::Outline,
    finish: paint::FinishLibrary,
    #[cfg(feature = "aircraft")]
    axes: [f64; 3],
    #[cfg(feature = "aircraft")]
    lights: bool,
    cut: Option<Side>,
    interlock: Interlock,
    quad: u8,
    streams: Option<(flow::Presentation, Option<flow::Presentation>)>,
    flow_key: Option<(Side, u8, bool, bool)>,
    show_flow: bool,
    ground: bool,
    station: usize,
    running: bool,
    reduced: bool,
    reflections: bool,
    flaps: Ramp,
    spoilers: Ramp,
    #[cfg(feature = "aircraft")]
    stand: stand::Stand,
    #[cfg(feature = "aircraft")]
    detail: detail::Detail,
    #[cfg(feature = "aircraft")]
    lesson: training::Lesson,
    #[cfg(feature = "aircraft")]
    walk_press: Option<[f32; 3]>,
    scrub: (u32, u32),
    #[cfg(feature = "aircraft")]
    doors: crate::doors::Doors,
    #[cfg(feature = "aircraft")]
    atlas: paint::Atlas,
    #[cfg(feature = "aircraft")]
    walk: navigation::Walk,
    #[cfg(feature = "aircraft")]
    ui: ui::Shell,
    #[cfg(feature = "aircraft")]
    gear: Ramp,
    #[cfg(feature = "aircraft")]
    safety: bool,
    #[cfg(feature = "aircraft")]
    pending_bays: u128,
    #[cfg(feature = "aircraft")]
    panels: [Ramp; service::PANELS.len()],
    #[cfg(feature = "aircraft")]
    placards: Option<gfx::TextureId>,
    #[cfg(feature = "aircraft")]
    cabins: cabin::CabinJobs,
}
impl Runtime {
    fn new(standalone: bool, w: u32, h: u32) -> Result<Self, String> {
        let mut renderer = Renderer::new()?;
        let mut models = vec![];
        #[cfg(feature = "aircraft")]
        let mut atlas = paint::Atlas::default();
        #[cfg(feature = "aircraft")]
        let mut walk = navigation::Walk::default();
        #[cfg(feature = "aircraft")]
        if !standalone {
            atlas.init_profile(&mut renderer, airframe::height)?;
            atlas.set(paint::Livery::Peacock, &mut renderer);
            let mut body = airframe::build(&[]);
            cabin::fit_doors(&mut body);
            walk.set_profile(airframe::height);
            let undercarriage = gear::build_with_body(&body);
            for part in &mut body {
                cabin::cut_window(part);
                if part.id.starts_with("wing/") {
                    gear::cut_wing_wells(&mut part.mesh);
                } else if part.id.starts_with("body/") {
                    gear::cut_wells(&mut part.mesh, true);
                }
            }
            service::cut_host(&mut body);
            body.extend(undercarriage);
            body.extend(cabin::frames());
            let mut ground = geometry::Builder::new();
            let floor = |x: f64, z| [x, -(x + 0.0381) * 10.05 / 614. - 0.004, z];
            ground.quad(
                floor(-65., -65.),
                floor(-65., 65.),
                floor(65., 65.),
                floor(65., -65.),
            );
            body.push(Part::new("ground", ground.finish(), 0xffffff));
            models.push(Assembly::upload(&mut renderer, body, None, false, false)?);
        }
        for side in [Side::Left, Side::Right] {
            if standalone && side == Side::Right {
                continue;
            }
            models.push(Assembly::upload(
                &mut renderer,
                powerplant::build(side, standalone),
                Some(side),
                standalone,
                standalone,
            )?);
        }
        #[cfg(feature = "aircraft")]
        let wing = {
            renderer.prepare_wing()?;
            renderer.upload_rgba(
                768,
                224,
                &airframe::engravings::atlas(),
                gfx::TextureOptions::default(),
            )?
        };
        let mut interlock = Interlock::default();
        if standalone {
            interlock.request(Mode::Section);
            interlock.tick(1.);
        }
        renderer.request_warmup();
        Ok(Self {
            renderer,
            camera: Camera::new(w, h, standalone),
            supersampled: None,
            standalone,
            models,
            draws: Vec::new(),
            clock: 0.,
            last: None,
            settle: settle::Settle::default(),
            tags: tags::Tags::default(),
            flow_lesson: Default::default(),
            #[cfg(feature = "aircraft")]
            controls: Default::default(),
            #[cfg(feature = "aircraft")]
            wing,
            #[cfg(feature = "aircraft")]
            stencil: None,
            #[cfg(feature = "aircraft")]
            deck: false,
            #[cfg(feature = "aircraft")]
            outline: outline::Outline::default(),
            #[cfg(feature = "aircraft")]
            axes: [0.; 3],
            #[cfg(feature = "aircraft")]
            lights: false,
            finish: paint::FinishLibrary::default(),
            revision: 0,
            cut: standalone.then_some(Side::Left),
            interlock,
            quad: 0,
            streams: None,
            flow_key: None,
            show_flow: true,
            ground: false,
            station: 0,
            #[cfg(feature = "aircraft")]
            walk,
            #[cfg(feature = "aircraft")]
            ui: ui::Shell::default(),
            #[cfg(feature = "aircraft")]
            gear: Ramp::default(),
            #[cfg(feature = "aircraft")]
            safety: false,
            #[cfg(feature = "aircraft")]
            pending_bays: 0,
            #[cfg(feature = "aircraft")]
            panels: [Ramp::default(); service::PANELS.len()],
            #[cfg(feature = "aircraft")]
            placards: None,
            #[cfg(feature = "aircraft")]
            cabins: Default::default(),
            running: standalone,
            reduced: false,
            reflections: true,
            flaps: Ramp::default(),
            spoilers: Ramp::default(),
            #[cfg(feature = "aircraft")]
            stand: stand::Stand::default(),
            #[cfg(feature = "aircraft")]
            detail: detail::Detail::default(),
            #[cfg(feature = "aircraft")]
            lesson: training::Lesson::default(),
            #[cfg(feature = "aircraft")]
            walk_press: None,
            scrub: (0, 101),
            #[cfg(feature = "aircraft")]
            doors: crate::doors::Doors::default(),
            #[cfg(feature = "aircraft")]
            atlas,
        })
    }
    fn ensure_accessories(&mut self) -> Result<(), String> {
        for side in [Side::Left, Side::Right] {
            if self.standalone && side == Side::Right
                || self
                    .models
                    .iter()
                    .any(|m| m.engine == Some(side) && m.group == Group::Accessories)
            {
                continue;
            }
            let mut m = Assembly::upload_group(
                &mut self.renderer,
                powerplant::accessories::build_inspection(side),
                Some(side),
                self.standalone,
                false,
                Group::Accessories,
            )?;
            m.inspection_finishes();
            self.models.push(m);
        }
        Ok(())
    }
    fn select(&mut self, side: Side) -> Result<(), String> {
        self.select_travel(0);
        #[cfg(feature = "aircraft")]
        self.latch_hatches();
        if self.cut == Some(side) && self.interlock.wanted == Mode::Section {
            self.interlock.request(Mode::Closed);
            return Ok(());
        }
        if !self
            .models
            .iter()
            .any(|m| m.engine == Some(side) && m.detailed)
        {
            let next = Assembly::upload(
                &mut self.renderer,
                powerplant::build(side, true),
                Some(side),
                self.standalone,
                true,
            )?;
            self.models.push(next);
        }
        self.cut = Some(side);
        self.interlock.request(Mode::Section);
        self.running = !self.reduced;
        self.quad = if side == Side::Left { 0 } else { 1 };
        if !self.standalone {
            self.camera.engine(side);
        }
        self.revision += 1;
        Ok(())
    }
    #[cfg(feature = "aircraft")]
    fn ensure(&mut self, i: usize) -> Result<(), String> {
        if (1..=10).contains(&i) {
            if self.cabins.pending(i) {
                self.cabin_job(i)?;
            }
            if self.reduced {
                while let Some(key) = self.cabins.next(i) {
                    self.cabin_job(key)?;
                }
            }
            return Ok(());
        }
        let group = Group::Interior(i);
        if self.models.iter().any(|m| m.group == group) {
            return Ok(());
        }
        let parts = if i == 0 {
            service::radar::build()
        } else {
            #[cfg(target_arch = "wasm32")]
            {
                let Some(bytes) = host::bay(i - 11) else {
                    self.pending_bays |= 1 << (i - 11);
                    return Ok(());
                };
                self.pending_bays &= !(1 << (i - 11));
                bays::decode(&bytes).ok_or("invalid bay mesh packet")?
            }
            #[cfg(not(target_arch = "wasm32"))]
            service::PANELS[i - 11].interior()
        };
        self.mount_parts(group, parts)
    }
    #[cfg(feature = "aircraft")]
    fn cabin_job(&mut self, key: usize) -> Result<(), String> {
        let (zone, parts) = cabin::CabinJobs::build(key);
        self.mount_parts(Group::Interior(zone), parts)?;
        self.cabins.complete(key);
        self.revision += 1;
        Ok(())
    }
    #[cfg(feature = "aircraft")]
    fn mount_parts(&mut self, group: Group, parts: Vec<contracts::Part>) -> Result<(), String> {
        if self.placards.is_none() && parts.iter().any(|p| p.id.ends_with("/placards")) {
            self.placards = Some(self.renderer.upload_rgba(
                1024,
                480,
                &cabin::placard_rgba(),
                gfx::TextureOptions::default(),
            )?);
        }
        let mut m = Assembly::upload_group(&mut self.renderer, parts, None, false, true, group)?;
        if matches!(group, Group::Interior(_)) {
            m.inspection_finishes();
        }
        self.models.push(m);
        Ok(())
    }
    #[cfg(feature = "aircraft")]
    fn toggle_props(&mut self) -> Result<(), String> {
        if !self.models.iter().any(|m| m.group == Group::Safety) {
            let mut m = Assembly::upload(&mut self.renderer, gear::props(), None, false, false)?;
            m.group = Group::Safety;
            self.models.push(m);
        }
        self.safety = !self.safety;
        self.controls.props = if self.safety { 31 } else { 0 };
        self.revision += 1;
        Ok(())
    }
    #[cfg(feature = "aircraft")]
    fn toggle_door(&mut self, i: usize) -> Result<(), String> {
        if i != 0 && self.stand.occupied(airframe::DOORS[i - 1].0) {
            host::status("请先撤离靠接车辆。");
            return Ok(());
        }
        self.ensure(i)?;
        self.camera.fov = 32.;
        self.doors.toggle(i, &mut self.camera);
        self.select_travel(20 + i as u32);
        self.revision += 1;
        Ok(())
    }
    #[cfg(feature = "aircraft")]
    fn toggle_panel(&mut self, i: usize) -> Result<(), String> {
        if self.stand.occupied(service::PANELS[i].id) {
            host::status("请先断开地面管线。");
            return Ok(());
        }
        let panel = service::PANELS[i];
        if panel.engine()
            && (self.interlock.active != Mode::Closed || self.interlock.wanted != Mode::Closed)
        {
            self.interlock.request(Mode::Closed);
            host::status("请待整罩合拢后再开检修门。");
            return Ok(());
        }
        self.ensure(11 + i)?;
        self.panels[i].toggle();
        self.select_travel(service::action(i));
        let (p, r, yaw, pitch) = service::PANELS[i].focus();
        self.camera.fov = 32.;
        self.camera.set(p.map(|v| v as f32), r, yaw, pitch);
        self.revision += 1;
        Ok(())
    }
    fn select_travel(&mut self, action: u32) {
        self.scrub = (action, 101);
        host::dom("#travel-inspector", "anchor", &action.to_string());
    }
    fn travel_readout(&mut self) {
        let p = match self.scrub.0 {
            #[cfg(feature = "aircraft")]
            a @ 20..=30 => self.doors.motion[(a - 20) as usize].position,
            #[cfg(feature = "aircraft")]
            a @ (70..=81 | 401..=459) => self.panels[service::index(a)].position,
            13 if self.interlock.active == Mode::Fan => self.interlock.travel.position,
            43 if self.interlock.active == Mode::Core => self.interlock.travel.position,
            13 | 43 => 0.,
            _ => return,
        };
        let percent = (p * 100.).round() as u32;
        if percent != self.scrub.1 {
            self.scrub.1 = percent;
            let (input, out) = if self.scrub.0 == 78 {
                ("#outflow-opening", "#outflow-percent")
            } else {
                ("#travel-input", "#travel-percent")
            };
            host::dom(input, "value", &percent.to_string());
            host::dom(out, "text", &format!("{percent}%"));
        }
    }
    fn seek_travel(&mut self, percent: f32) -> Result<(), String> {
        let t = (percent as f64 / 100.).clamp(0., 1.);
        self.scrub.1 = 101;
        let target = match self.scrub.0 {
            a @ (13 | 43) => {
                let mode = if a == 13 { Mode::Fan } else { Mode::Core };
                if !matches!(self.interlock.active, Mode::Closed) && self.interlock.active != mode {
                    host::status("请等上一个机构收回后再调节开度。");
                    return Ok(());
                }
                self.ensure_accessories()?;
                self.interlock.request(mode);
                if t == 0. {
                    self.interlock.request(Mode::Closed);
                }
                &mut self.interlock.travel
            }
            #[cfg(feature = "aircraft")]
            a @ (20..=30 | 70..=81 | 401..=459) => {
                let k = if a < 70 {
                    a - 20
                } else {
                    service::index(a) as u32 + 11
                } as usize;
                let id = match k {
                    0 => "radome",
                    1..=10 => airframe::DOORS[k - 1].0,
                    _ => service::PANELS[k - 11].id,
                };
                if self.stand.occupied(id) {
                    host::status("请先断开管线或撤离靠接车辆。");
                    return Ok(());
                }
                if t > 0. {
                    self.ensure(k)?;
                }
                if k < 11 {
                    &mut self.doors.motion[k]
                } else {
                    &mut self.panels[k - 11]
                }
            }
            _ => return Ok(()),
        };
        *target = Ramp {
            position: t,
            target: t,
        };
        self.revision += 1;
        Ok(())
    }
    fn sync(&self) {
        let set = |id, on| {
            host::dom(
                &format!("[data-action='{id}']"),
                "aria-pressed",
                if on { "true" } else { "false" },
            )
        };
        self.sync_flow();
        set(8, self.reflections);
        set(
            10,
            self.cut == Some(Side::Left) && self.interlock.wanted == Mode::Section,
        );
        set(
            11,
            self.cut == Some(Side::Right) && self.interlock.wanted == Mode::Section,
        );
        set(12, self.running);
        set(13, self.interlock.wanted == Mode::Fan);
        set(14, self.interlock.wanted == Mode::Reverse);
        set(16, self.spoilers.target != 0.);
        set(43, self.interlock.wanted == Mode::Core);
        set(63, self.show_flow);
        #[cfg(feature = "aircraft")]
        {
            for (i, r) in self.doors.motion.iter().enumerate() {
                set(20 + i, r.target != 0.)
            }
            for (i, r) in self.panels.iter().enumerate() {
                set(service::action(i) as usize, r.target != 0.)
            }
            set(41, self.gear.target != 0.);
            set(42, self.safety);
            self.sync_equipment();
            set(87, self.lights);
        }
    }
    fn command(&mut self, action: u32, v: f32) -> Result<(), String> {
        if action == 98 {
            return self.seek_travel(v);
        }
        if matches!(action, 10 | 11 | 14 | 91 | 93) {
            self.select_travel(0);
        }
        #[cfg(feature = "aircraft")]
        {
            if matches!(action, 10 | 11 | 13 | 14 | 43 | 91) {
                self.latch_hatches();
            }
            self.outline.focus(action);
            if matches!(action,1|10|11|13|14|20..=30|43|44|70..=81|401..=459|90|91|97) {
                self.controls.split.target = 0.;
            }
            if self.camera.fov == 80.
                && matches!(action,1|13|14|20..=43|70..=81|401..=459|90|91|180..=193)
            {
                self.camera.fov = 32.;
                if matches!(action, 13 | 43 | 14) {
                    if let Some(side) = self.cut {
                        self.camera.engine(side);
                    }
                }
            }
        }
        if matches!(action, 13 | 43) || (action == 91 && v == 3.) {
            self.ensure_accessories()?;
            if matches!(action, 13 | 43) {
                self.select_travel(action);
                host::status(if action == 43 {
                    "检视核心机 · 先开风扇包皮，再开反推罩"
                } else {
                    "检视风扇附件舱"
                });
            }
            if !self.standalone && matches!(action, 13 | 43) {
                let side = self.cut.unwrap_or(if self.camera.eye()[2] >= 0. {
                    Side::Left
                } else {
                    Side::Right
                });
                let s = if side == Side::Left { 1. } else { -1. };
                self.camera.fov = 40.;
                let x = if action == 43 { 573. } else { 520. };
                let station = contracts::world([x, 754., 201. * s]).map(|a| a as f32);
                let aspect = self.camera.width as f32 / self.camera.height.max(1) as f32;
                self.camera.set(
                    station,
                    (if action == 43 { 4.20 } else { 4.12 }) * (1.21 / aspect).max(1.),
                    (if action == 43 { 0.15_f32 } else { -0.48_f32 }).atan2(s as f32),
                    -0.385,
                );
            }
            if self.standalone && matches!(action, 13 | 43) {
                self.camera.home(true);
                self.camera.radius *= 1.10;
                self.camera.pitch = if action == 43 { -0.426 } else { -0.37 };
                if action == 43 {
                    self.camera.yaw = -0.12;
                }
            }
        }
        match action {
            1 => self.camera.home(self.standalone),
            2 => self.camera.zoom(0.78),
            3 => self.camera.zoom(1.28),
            4 => self
                .camera
                .set(self.camera.target, self.camera.radius, 0., 0.),
            5 => self.camera.set(
                self.camera.target,
                self.camera.radius,
                -std::f32::consts::FRAC_PI_2,
                0.,
            ),
            6 => self
                .camera
                .set(self.camera.target, self.camera.radius, 0., 1.569),
            7 => self
                .camera
                .set(self.camera.target, self.camera.radius, 0., -1.569),
            8 => self.reflections = !self.reflections,
            10 => self.select(Side::Left)?,
            11 if !self.standalone => self.select(Side::Right)?,
            12 => self.running = !self.running,
            13 => self.interlock.toggle(Mode::Fan),
            14 => {
                self.interlock.toggle(Mode::Reverse);
                self.running = !self.reduced;
            }
            43 => self.interlock.toggle(Mode::Core),
            65 => {
                self.quad = (self.quad + 1) % 4;
                let sign = if matches!(self.quad, 0 | 3) { 1. } else { -1. };
                self.camera.yaw = (-0.19f32).atan2(sign);
                let inward = !self.standalone && (self.cut == Some(Side::Left)) != (sign > 0.);
                if inward {
                    // Remain inside the gap between the nacelle and the belly.
                    self.camera.radius = 2.81;
                    self.camera.fov = 80.;
                    self.camera.yaw = (-0.28f32).atan2(sign);
                    self.camera.pitch = if self.quad < 2 { 0.24 } else { -0.24 };
                } else {
                    self.camera.radius = if self.standalone { 6.65 } else { 6.7 };
                    self.camera.fov = if self.standalone { 35. } else { 32. };
                    self.camera.pitch = if self.quad < 2 { 0.40 } else { -0.40 };
                }
                self.revision += 1;
            }
            50 | 60..=64 | 66..=68 => self.flow_command(action, v)?,
            #[cfg(feature = "aircraft")]
            92..=97 => self.equipment(action, v)?,
            #[cfg(feature = "aircraft")]
            84..=86 => {
                self.axes[action as usize - 84] = (v as f64 / 100.).clamp(-1., 1.);
                self.revision += 1;
            }
            #[cfg(feature = "aircraft")]
            87 => self.lights = !self.lights,
            #[cfg(feature = "aircraft")]
            88 => {
                self.axes = [0.; 3];
                self.controls.trim = 0.;
                host::dom("#surface-trim", "value", "0");
                self.revision += 1;
                host::dom(
                    "[data-action='84'],[data-action='85'],[data-action='86']",
                    "value",
                    "0",
                );
            }
            #[cfg(feature = "aircraft")]
            90 | 100..=193 => self.station_command(action, v)?,
            #[cfg(feature = "aircraft")]
            91 => {
                let preset = v as u32;
                self.controls.trim = 0.;
                host::dom("#surface-trim", "value", "0");
                if preset == 1 {
                    self.controls.props = 31;
                }
                if self.safety != (preset == 1) {
                    self.toggle_props()?;
                }
                self.interlock.request(match preset {
                    3 => Mode::Fan,
                    5 => Mode::Reverse,
                    _ => Mode::Closed,
                });
                self.gear.target = 0.;
                self.flaps.target = if preset >= 4 { 1. } else { 0. };
                self.spoilers.target = if preset == 5 { 1. } else { 0. };
                self.lights = preset == 2;
                self.running = preset == 5;
                self.axes = [0.; 3];
                host::dom(
                    "[data-action='84'],[data-action='85'],[data-action='86']",
                    "value",
                    "0",
                );
                host::dom(
                    "#surface-flap",
                    "value",
                    if preset >= 4 { "8" } else { "0" },
                );
                host::dom(
                    "output[for=surface-flap]",
                    "text",
                    if preset >= 4 { "40" } else { "收上" },
                );
            }
            #[cfg(feature = "aircraft")]
            41 => self.gear.toggle(),
            #[cfg(feature = "aircraft")]
            42 => self.toggle_props()?,
            #[cfg(feature = "aircraft")]
            70..=81 | 401..=459 => self.toggle_panel(service::index(action))?,
            #[cfg(feature = "aircraft")]
            40 => self.atlas.set(
                match v as u32 {
                    1 => paint::Livery::Jinbei,
                    2 => paint::Livery::Plain,
                    _ => paint::Livery::Peacock,
                },
                &mut self.renderer,
            ),
            15 => self.flaps.target = (v as f64 / 40.).clamp(0., 1.),
            16 => self.spoilers.toggle(),
            #[cfg(feature = "aircraft")]
            20..=30 => self.toggle_door((action - 20) as usize)?,
            _ => {}
        }
        Ok(())
    }
    fn active(&self, group: Group) -> bool {
        match group {
            Group::Base => true,
            Group::Accessories => matches!(self.interlock.active, Mode::Fan | Mode::Core),
            #[cfg(feature = "aircraft")]
            Group::Hangar => self.stand.env == 1,
            #[cfg(feature = "aircraft")]
            Group::Deck => self.deck,
            #[cfg(feature = "aircraft")]
            Group::Safety => self.safety || self.lesson.quiz(),
            #[cfg(feature = "aircraft")]
            Group::Interior(i) => {
                if i < 11 {
                    cabin::active(i, |j| self.doors.motion[j].position > 0.)
                } else {
                    self.panels[i - 11].position > 0.
                }
            }
        }
    }
    fn input(&mut self, k: u32, a: f32, b: f32, c: f32, d: f32) -> Result<(), String> {
        if k == 14 {
            let enabled = a != 0.;
            if enabled != self.supersampled.is_some() {
                self.renderer.reset_shadows();
                self.finish.set_extreme(enabled, &mut self.renderer);
                #[cfg(feature = "aircraft")]
                self.atlas.set_extreme(enabled, &mut self.renderer);
            }
            self.supersampled = enabled.then_some([(b as u32).max(1), (c as u32).max(1)]);
            return Ok(());
        }
        if k == 13 {
            self.reduced = a != 0.;
            if self.reduced {
                self.running = false;
                self.sync();
            }
            return Ok(());
        }
        #[cfg(feature = "aircraft")]
        if !self.standalone {
            if k == 12 {
                self.outline.hover(a as u32, b != 0.);
                return Ok(());
            }
            let active = self.walk.active;
            if k == 8 && !matches!(a as u32,8|12|40|61..=64|200..=202) && self.deck {
                self.camera.fov = 32.;
                self.deck = false;
            }
            if self.lesson.input(k, a, b, c, d, &mut self.walk) {
                if a == 210. && b == 38. && self.doors.motion[4].target == 0. {
                    self.toggle_door(4)?;
                    self.sync();
                }
                if a == 210. && b == 5. {
                    if !self.models.iter().any(|m| m.group == Group::Deck) {
                        let mut model = Assembly::upload(
                            &mut self.renderer,
                            airframe::flightdeck::interior(),
                            None,
                            false,
                            true,
                        )?;
                        model.group = Group::Deck;
                        let screen = self.renderer.upload_rgba(
                            1256,
                            416,
                            &airframe::flightdeck::displays(),
                            gfx::TextureOptions::default(),
                        )?;
                        for (p, d) in model.parts.iter().zip(&mut model.template) {
                            d.material.face = gfx::Face::Both;
                            if p.id == "flight-deck-displays" {
                                d.material.shading = gfx::Shading::Unlit;
                                d.material.albedo = Some(screen);
                            }
                        }
                        self.models.push(model);
                    }
                    self.deck = true;
                }
                if let Some((at, r, y, p, fov, lens)) = self
                    .lesson
                    .take_view(self.camera.width as f32 / self.camera.height as f32)
                {
                    self.camera.set(at, r, y, p);
                    self.camera.fov = fov;
                    self.camera.lens = lens;
                }
                if self.deck && a == 210. {
                    self.camera.set(
                        contracts::world([16., 837., 0.]).map(|v| v as f32),
                        0.90,
                        std::f32::consts::FRAC_PI_2,
                        0.39,
                    );
                    self.camera.fov = 83.;
                }
                if self.lesson.quiz() && !self.models.iter().any(|m| m.group == Group::Safety) {
                    self.toggle_props()?;
                    self.safety = false;
                }
                self.ui.walk(&self.walk);
                self.revision += 1;
                return Ok(());
            }
            if self.stand.input(&self.camera, &self.walk, (k, a, b, c, d)) {
                return Ok(());
            }
            let walk_click = if active {
                if k == 1 {
                    self.walk_press = Some([a, b, d]);
                }
                if k == 4 || k == 9 {
                    self.walk_press = None;
                }
                if k == 3 {
                    self.walk_press
                        .take()
                        .is_some_and(|[x, y, id]| id == d && (x - a).hypot(y - b) < 6.)
                } else {
                    false
                }
            } else {
                false
            };
            let consumed = self.walk.input(k, a, b, c, d);
            if walk_click {
                let eye = self.walk.eye();
                let dir = self
                    .camera
                    .ray_from([a, b], eye, self.walk.look(), self.walk.fov());
                self.pick(eye, dir)?;
                return Ok(());
            }
            if self.walk.active || active {
                self.ui.walk(&self.walk);
            }
            if consumed || self.ui.input(k, a, b, c, d) {
                return Ok(());
            }
        }
        if k == 8 {
            self.command(a as u32, b)?;
            self.sync();
            return Ok(());
        }
        if k == 6 {
            match a as u32 {
                32 => self.running = !self.running,
                27 => {
                    self.interlock.request(Mode::Closed);
                    self.camera.home(self.standalone);
                }
                48 => self.camera.home(self.standalone),
                _ => {}
            }
        }
        if let Some(xy) = self.camera.gesture(k, a, b, c, d) {
            let eye = self.camera.eye();
            self.pick(eye, self.camera.ray(xy))?;
        }
        Ok(())
    }
    fn pick(&mut self, eye: [f32; 3], dir: [f32; 3]) -> Result<(), String> {
        let Some(ray) = scene::Ray::new(eye, dir) else {
            return Ok(());
        };
        let hit = self
            .models
            .iter()
            .enumerate()
            .filter(|(_, m)| self.active(m.group) && m.selected(self.cut, self.standalone))
            .filter_map(|(j, m)| {
                m.scene
                    .hit(ray, scene::Query::default())
                    .map(|h| (j, h.node.slot as usize, h.distance, h.inspect_id))
            })
            .min_by(|a, b| a.2.total_cmp(&b.2));
        if let Some((j, i, _, part_id)) = hit {
            #[cfg(feature = "aircraft")]
            {
                let id = part_id;
                if let Some(k) = service::engine_index(id) {
                    self.command(service::action(k), 0.)?;
                    self.sync();
                    return Ok(());
                }
                if let Some(n) = id
                    .strip_prefix("pressure-refuel/switch-")
                    .and_then(|s| s.parse::<u32>().ok())
                    .filter(|n| *n < 3)
                {
                    return self.station_command(143 + n, 0.);
                }
                let inspect = if id.contains("brake-wear-pin") {
                    "brake-wear-pin"
                } else if id.contains("fan-cowl") {
                    "fan-cowl"
                } else {
                    id.split('/').next().unwrap_or(id)
                };
                if self.lesson.report(inspect) {
                    return Ok(());
                }
                self.lesson.inspect(inspect);
            }
            if self.models[j].group == Group::Accessories {
                return Ok(());
            }
            if let Some(side) = self.models[j].engine {
                self.select(side)?;
            } else {
                #[cfg(feature = "aircraft")]
                {
                    let id = &self.models[j].parts[i].id;
                    if let Some(index) = crate::doors::Doors::index(id) {
                        self.command(20 + index as u32, 0.)?;
                    } else if let Some(n) = service::PANELS
                        .iter()
                        .position(|p| id.split('/').next() == Some(p.id))
                    {
                        self.command(service::action(n), 0.)?;
                    }
                }
                #[cfg(not(feature = "aircraft"))]
                let _ = (i, part_id);
            }
            self.sync();
        }
        Ok(())
    }
    fn paint(&mut self, t: f64) -> Result<bool, String> {
        let dt = self
            .last
            .replace(t)
            .map_or(0., |v| ((t - v) / 1000.).clamp(0., 0.05));
        if self.running {
            self.clock += dt;
        }
        // Schedule at most one shared room or opposite leaf per presentation.
        // Closing drops uncommitted work. A reversal resumes from committed IDs.
        #[cfg(feature = "aircraft")]
        let more_cabin = if let Some(job) = (1..=10)
            .filter(|&i| self.doors.motion[i].target > 0.)
            .find_map(|i| self.cabins.next(i))
        {
            self.cabin_job(job)?;
            true
        } else {
            false
        };
        let elapsed = dt;
        let dt = if self.reduced { 3. } else { elapsed };
        let previous = self.interlock.travel.position;
        let reversing = self.interlock.active == Mode::Reverse;
        let mechanical =
            self.interlock.tick(dt) | self.flaps.tick(dt, 1.4) | self.spoilers.tick(dt, 0.5);
        if reversing && self.interlock.active != Mode::Reverse {
            self.sync_flow();
        }
        #[cfg(feature = "aircraft")]
        let mechanical = {
            let mut active = mechanical
                | self.controls.split.tick(dt, 0.85)
                | self.doors.tick(dt)
                | self.gear.tick(dt, 2.1);
            let mut pending = self.pending_bays;
            while pending != 0 {
                let i = pending.trailing_zeros() as usize;
                pending &= pending - 1;
                if self.panels[i].target > 0. {
                    self.ensure(i + 11)?;
                } else {
                    self.pending_bays &= !(1 << i);
                }
            }
            for (i, r) in self.panels.iter_mut().enumerate() {
                if self.pending_bays & (1 << i) != 0 {
                    r.position = 0.;
                    continue;
                }
                active |= r.tick(dt, 0.9);
            }
            active
        };
        if self.interlock.active != Mode::Section && self.interlock.wanted != Mode::Section {
            self.cut = None;
        }
        self.travel_readout();
        let touring = self.flow_tick(t);
        let turning = self.running
            && (self.standalone || self.cut.is_some() || self.interlock.active == Mode::Reverse);
        let settled = self
            .cut
            .filter(|_| self.interlock.progress(Mode::Section) >= 1.)
            .map(|s| (s, self.quad));
        let more = self.settle.run(&self.models, settled, &mut self.renderer)?;
        let moving = mechanical || self.camera.is_moving();
        #[cfg(feature = "aircraft")]
        let moving = moving | self.station_tick(elapsed)?;
        if mechanical || previous != self.interlock.travel.position {
            self.revision = self.revision.wrapping_add(1);
        }
        let c = &self.camera;
        let mut frame = if self.standalone {
            Frame::engine(c.width, c.height)
        } else {
            Frame::studio(c.width, c.height)
        };
        // Scale depth precision with orbit distance so that window trim and skin
        // remain separate even on a 24-bit default framebuffer.
        frame.near = (c.radius * 0.025).clamp(0.025, 1.8);
        frame.look_at(c.eye(), c.target, c.fov);
        c.frame_photo(&mut frame.projection_view);
        #[cfg(feature = "aircraft")]
        if self.walk.active {
            frame.near = 0.025;
            frame.look_at(self.walk.eye(), self.walk.look(), self.walk.fov());
        }
        frame.reflections = self.reflections;
        if !self.standalone {
            frame.shadow = match (self.supersampled.is_some(), moving) {
                (true, false) => Shadow::Extreme,
                (true, true) => Shadow::ExtremePreview,
                (false, true) => Shadow::Preview,
                (false, false) => Shadow::Full,
            };
        }
        frame.shadow_revision = self.revision;
        let frustum = scene::Frustum::new(frame.projection_view);
        self.draws.clear();
        #[cfg(feature = "aircraft")]
        {
            self.stand
                .render(&mut frame, &mut self.draws, &mut self.renderer)?;
            self.lesson
                .project(&frame.projection_view, frame.eye, c.width, c.height);
        }
        let [rotor, high] = section::spins(self.clock);
        let [fan, core] = self.interlock.maintenance();
        #[cfg(feature = "aircraft")]
        let powered = self.lights
            || (self.stand.env == 2
                && self
                    .stand
                    .apron
                    .as_ref()
                    .is_some_and(|a| a.dusk || a.connected(0)));
        #[cfg(feature = "aircraft")]
        let faulty = self.lesson.fault("fan-cowl");
        for m in &mut self.models {
            if !m.selected(self.cut, self.standalone) {
                continue;
            }
            if m.group == Group::Accessories && fan == 0. && core == 0. {
                continue;
            }
            #[cfg(feature = "aircraft")]
            let active = match m.group {
                Group::Base | Group::Accessories => true,
                Group::Safety => self.safety || self.lesson.quiz(),
                Group::Hangar => self.stand.env == 1,
                Group::Deck => self.deck,
                Group::Interior(i) if i < 11 => {
                    cabin::active(i, |j| self.doors.motion[j].position > 0.)
                }
                Group::Interior(i) => self.panels[i - 11].position > 0.,
            };
            #[cfg(feature = "aircraft")]
            if !active {
                continue;
            }
            #[cfg(feature = "aircraft")]
            let banked = self.controls.trim != 0.
                || self.axes != [0.; 3]
                || self.controls.split.position != 0.
                || self.panels[25..].iter().any(|r| r.position != 0.)
                || self.doors.motion[1..].iter().any(|r| r.position != 0.);
            #[cfg(not(feature = "aircraft"))]
            let banked = false;
            let grouped = if m.engine.is_some() {
                self.interlock.progress(Mode::Reverse) == 0.
                    && self.interlock.progress(Mode::Core) == 0.
            } else {
                !banked && self.flaps.position == 0. && self.spoilers.position == 0.
            };
            if let Some(side) = m.engine {
                if m.group == Group::Accessories {
                    powerplant::accessories::actuate(&mut m.parts, side, fan, core);
                } else {
                    #[cfg(feature = "aircraft")]
                    let fan = if faulty && side == Side::Left {
                        fan.max(0.035)
                    } else {
                        fan
                    };
                    powerplant::actuate(
                        &mut m.parts,
                        side,
                        fan,
                        core,
                        self.interlock.progress(Mode::Reverse),
                    );
                }
            }
            for (idx, (p, &draw)) in m.parts.iter().zip(&m.template).enumerate() {
                let mut d = draw;
                #[cfg(feature = "aircraft")]
                {
                    if (p.id == "ground" && self.stand.env != 0)
                        || (m.group == Group::Safety
                            && !(self.safety && self.controls.visible(&p.id)
                                || self.lesson.fault(p.id.split('/').next().unwrap_or(""))))
                        || (m.group == Group::Hangar
                            && !self.stand.hangar.apply(&p.id, frame.eye, &mut d))
                    {
                        m.scene.set_visible(idx, false);
                        continue;
                    }
                }
                if let Some(side) = m.engine {
                    if let Some(cap) = p.id.strip_prefix("section-cap/") {
                        let visible = settled.is_some_and(|(engine, q)| {
                            engine == side
                                && cap.parse::<u8>().is_ok_and(|i| i == q || i == (q + 1) % 4)
                        });
                        m.scene.set_visible(idx, visible);
                        if !visible {
                            continue;
                        }
                    }
                    // Standalone reuses the study assembly when the cowls open.
                    // Restore both rendering and picking on every mode change.
                    let visible = if m.group == Group::Accessories {
                        powerplant::accessories::visible(&p.id, fan, core)
                    } else {
                        !m.detailed || powerplant::accessories::study_visible(&p.id, core)
                    };
                    m.scene.set_visible(idx, visible);
                    if !visible {
                        continue;
                    }
                    let spin = if p.id.starts_with("rotor/") {
                        rotor
                    } else if p.id.starts_with("high/") {
                        high
                    } else {
                        IDENTITY
                    };
                    d.model = multiply(m.install, multiply(spin, p.model));
                    #[cfg(feature = "aircraft")]
                    if let Some(i) = service::engine_index(&p.id) {
                        d.model =
                            multiply(service::PANELS[i].pose(self.panels[i].value()), d.model);
                    }
                    if self.cut == Some(side) && section::is_shell(&p.id) {
                        d.planes = section::clip_at(
                            self.quad,
                            self.interlock.progress(Mode::Section),
                            [
                                m.install[12] as f64,
                                m.install[13] as f64,
                                m.install[14] as f64,
                            ],
                        );
                    }
                } else {
                    #[cfg(feature = "aircraft")]
                    {
                        d.model = if let Some(mat) = self.doors.pose(&p.id) {
                            cabin::linkage(&p.id, mat)
                        } else if let Some(k) = service::part_index(&p.id) {
                            service::PANELS[k].pose_for(
                                &p.id,
                                if k == 8 {
                                    self.panels[k].position
                                } else {
                                    self.panels[k].value()
                                },
                            )
                        } else if p.id.starts_with("gear/") {
                            let pose = gear::pose(&p.id, self.gear.value());
                            if self.lesson.fault("brake-wear-pin") {
                                multiply(pose, gear::worn_offset(&p.id))
                            } else {
                                pose
                            }
                        } else {
                            multiply(
                                airframe::control_pose_with_roll(
                                    &p.id,
                                    self.flaps.value(),
                                    self.spoilers.value(),
                                    self.axes[0],
                                    self.axes[1],
                                    self.axes[2],
                                ),
                                p.model,
                            )
                        };
                        if matches!(m.group, Group::Interior(_)) || p.id.starts_with("radome/") {
                            d.material.face = gfx::Face::Both;
                        }
                        if p.id.ends_with("/placards") {
                            d.material.shading = gfx::Shading::Placard;
                            d.material.albedo = self.placards;
                        }
                    }
                }
                #[cfg(feature = "aircraft")]
                self.controls.pose(&mut d, &p.id, m.engine);
                m.scene.set_model(idx, d.model);
                m.scene.set_clip(idx, d.planes);
                #[cfg(feature = "aircraft")]
                {
                    let active = self.atlas.visible(&p.id)
                        && !(p.id == "static-wick" && self.lesson.fault("static-wick"));
                    m.scene.set_visible(idx, active);
                    if !active {
                        continue;
                    }
                    self.atlas.apply(&p.id, &mut d.material);
                    if let Some(side) = m.engine {
                        let paint_id =
                            if service::engine_index(&p.id).is_some() && !p.id.contains("/trim/") {
                                if p.id.ends_with("/-1") {
                                    "casing/fan-cowl/-1"
                                } else {
                                    "casing/fan-cowl/1"
                                }
                            } else {
                                &p.id
                            };
                        if let Some(id) = powerplant::goldfish(side, paint_id) {
                            self.atlas.apply(id, &mut d.material);
                        }
                    }
                    if let Some(i) =
                        p.id.strip_prefix("pressure-refuel/switch-")
                            .and_then(|n| n.parse::<usize>().ok())
                            .filter(|i| *i < 3)
                    {
                        let on = self.stand.env == 2
                            && self.stand.apron.as_ref().is_some_and(|a| a.valves[i]);
                        d.model = multiply(d.model, service::panel::switch_pose(i, on));
                        m.scene.set_model(idx, d.model);
                    }
                    if p.id.ends_with("/stencil") {
                        let levels = self
                            .stand
                            .apron
                            .as_ref()
                            .filter(|_| self.stand.env == 2)
                            .map_or([850., 300., 850.], |a| a.levels);
                        let key = levels.map(|v| v.round() as u32);
                        let id = match self.stencil {
                            Some((id, old)) => {
                                if key != old {
                                    self.renderer
                                        .update_rgba(id, &service::panel::screen_data(&levels))?;
                                }
                                id
                            }
                            None => self.renderer.upload_rgba(
                                512,
                                256,
                                &service::panel::screen_data(&levels),
                                gfx::TextureOptions::default(),
                            )?,
                        };
                        self.stencil = Some((id, key));
                        d.material.albedo = Some(id);
                    }
                    if p.id == "external-power/connected" || p.id == "external-power/not-in-use" {
                        let on = self.stand.env == 2
                            && self.stand.apron.as_ref().is_some_and(|a| a.connected(0));
                        if on == (p.id == "external-power/connected") {
                            d.material.emissive = if on { [2., 0.85, 0.08] } else { [1.4; 3] };
                        }
                    }
                    if p.id.ends_with("/glass")
                        && crate::doors::Doors::index(&p.id).is_some_and(|i| {
                            !cabin::active(i, |j| self.doors.motion[j].position > 0.)
                        })
                    {
                        // The unloaded cabin has no back wall to attenuate the sky.
                        d.material = gfx::Material::paint(0x162b39, 0.21, 0.26);
                        if powered {
                            d.material.emissive = [0.85, 0.57, 0.29];
                        }
                    }
                    if self.deck && self.camera.radius < 1.3 && p.id.starts_with("body/") {
                        // Use the actual apertures, not a second projected window mask.
                        d.material = gfx::Material::paint(0x343e46, 0.8, 0.);
                        d.material.face = gfx::Face::Back;
                    }
                    if self.deck && p.id.starts_with("windscreen/") {
                        d.material = d.material.transparent(0.20);
                        d.material.face = gfx::Face::Both;
                    }
                    if p.id.starts_with("wing-etch/") || p.id.ends_with("/etch") {
                        d.material.shading = gfx::Shading::Wing;
                        d.material.alpha_test = 0.32;
                        d.material.polygon_offset = Some([-1., -1.]);
                        d.material.albedo = Some(self.wing);
                        d.cast_shadow = false;
                    }
                    if p.id == "tail-skid/indicator" && self.lesson.fault("tail-skid") {
                        d.material.base = [0.96, 0.01, 0.01, 1.];
                    }
                    if powered {
                        let flash = if self.reduced {
                            0.
                        } else {
                            t.rem_euclid(1150.)
                        };
                        d.material.emissive = match p.id.as_str() {
                            "nav-light/red" => [5., 0.015, 0.],
                            "nav-light/green" => [0., 3., 0.42],
                            "beacon" if flash < 165. => [8., 0.04, 0.],
                            "strobe" if flash < 60. || (140.0..200.0).contains(&flash) => [7.; 3],
                            "landing-light" => [2.9, 2.7, 2.3],
                            "windows/l" | "windows/r" => [0.85, 0.57, 0.29],
                            _ => d.material.emissive,
                        };
                    }
                }
                if d.material.albedo.is_none() {
                    if let Some(style) = finish(&p.id, m.group == Group::Accessories) {
                        self.finish
                            .apply(style, &mut d.material, &mut self.renderer)?;
                    }
                }
                if m.detailed
                    && m.engine.is_some()
                    && m.engine == self.cut
                    && !self.settle.apply(idx, &mut d, &mut self.draws)
                {
                    continue;
                }
                if grouped && crate::closed::member(&p.id) {
                    continue;
                }
                if m.scene.in_frustum(idx, &frustum) {
                    self.draws.push(d);
                }
            }
            if grouped {
                for &(mut d, brushed, ink) in &m.latched {
                    #[cfg(not(feature = "aircraft"))]
                    let _ = ink;
                    #[cfg(feature = "aircraft")]
                    if ink {
                        d.material.shading = gfx::Shading::Wing;
                        d.material.alpha_test = 0.32;
                        d.material.polygon_offset = Some([-1., -1.]);
                        d.material.albedo = Some(self.wing);
                        d.cast_shadow = false;
                    }
                    if brushed {
                        self.finish.apply(
                            paint::Finish::Brushed,
                            &mut d.material,
                            &mut self.renderer,
                        )?;
                    }
                    d.model = m.install;
                    #[cfg(feature = "aircraft")]
                    self.controls.pose(&mut d, "latched", m.engine);
                    if m.engine.is_some() && self.cut == m.engine {
                        d.planes = section::clip_at(
                            self.quad,
                            self.interlock.progress(Mode::Section),
                            [
                                m.install[12] as f64,
                                m.install[13] as f64,
                                m.install[14] as f64,
                            ],
                        );
                    }
                    self.draws.push(d);
                }
            }
        }
        #[cfg(feature = "aircraft")]
        self.outline.draw(&mut self.renderer, &mut self.draws)?;
        self.tags(&frame);
        #[cfg(feature = "aircraft")]
        let more = {
            let c = &self.camera;
            let (at, fov) = if self.walk.active {
                (self.walk.look(), self.walk.fov())
            } else {
                (c.target, c.fov)
            };
            let candidates: Vec<&Assembly> = self
                .models
                .iter()
                .filter(|m| self.active(m.group) && m.selected(self.cut, self.standalone))
                .collect();
            let probe = |u: f32, v: f32| {
                if !self.walk.active && c.radius > 11. {
                    return None;
                }
                let xy = [u * c.width as f32, v * c.height as f32];
                let dir = if self.walk.active {
                    c.ray_from(xy, frame.eye, at, fov)
                } else {
                    c.ray(xy)
                };
                let ray = scene::Ray::new(frame.eye, dir)?;
                let (id, h) = candidates
                    .iter()
                    .filter_map(|m| {
                        m.scene
                            .hit(
                                ray,
                                scene::Query {
                                    far: 11.,
                                    ..Default::default()
                                },
                            )
                            .map(|h| (&m.parts[h.node.slot as usize].id, h))
                    })
                    .min_by(|a, b| a.1.distance.total_cmp(&b.1.distance))?;
                (id.starts_with("body/")
                    || crate::doors::Doors::index(id).is_some()
                    || service::PANELS.iter().any(|p| id == p.id))
                .then_some(h.position)
            };
            self.atlas
                .adapt(&mut self.renderer, frame.projection_view, t, probe)
                || more
        };
        let reverse = self.interlock.progress(Mode::Reverse) > 0.99;
        let active = if reverse { Some(Side::Left) } else { self.cut };
        let key = active
            .filter(|_| self.show_flow)
            .map(|side| (side, self.quad, reverse || self.ground, reverse));
        if key != self.flow_key {
            if let Some((streams, other)) = self.streams.take() {
                streams.dispose(&mut self.renderer);
                if let Some(right) = other {
                    right.dispose(&mut self.renderer);
                }
            }
            self.flow_key = None;
            if let Some((side, q, ground, reverse)) = key {
                let primary =
                    flow::Presentation::new(side, q, ground, reverse, &mut self.renderer)?;
                // Both sleeves deploy together. Sample the right duct separately
                // so the asymmetric walls are preserved without a reflected pose.
                let other = if reverse && !self.standalone {
                    match flow::Presentation::new(Side::Right, q, ground, true, &mut self.renderer)
                    {
                        Ok(right) => Some(right),
                        Err(e) => {
                            primary.dispose(&mut self.renderer);
                            return Err(e);
                        }
                    }
                } else {
                    None
                };
                self.streams = Some((primary, other));
            }
            self.flow_key = key;
        }
        if let (Some(side), Some((primary, other))) = (active, self.streams.as_mut()) {
            for (side, streams) in [(side, Some(primary)), (Side::Right, other.as_mut())] {
                let Some(streams) = streams else { continue };
                let install = if self.standalone {
                    IDENTITY
                } else {
                    translation(side.install([0.; 3]))
                };
                streams.filter = self.flow_lesson.branch;
                streams.draw(self.clock, &mut self.renderer, &mut self.draws, install)?;
            }
        }
        #[cfg(feature = "aircraft")]
        let moving = moving
            | self
                .detail
                .frame(&self.models, &mut self.draws, &frame, &mut self.renderer);
        if let Some([width, height]) = self.supersampled {
            frame.width = width;
            frame.height = height;
        }
        self.renderer.render(&frame, &self.draws)?;
        #[cfg(feature = "aircraft")]
        let more = more || more_cabin || (powered && !self.reduced);
        Ok(more || moving || turning || touring || (reverse && self.show_flow && self.running))
    }
}
#[cfg(feature = "aircraft")]
pub fn bitmap_ready(ticket: u32, handle: u32, w: u32, h: u32) {
    APP.with(|a| {
        if let Some(r) = a.borrow_mut().as_mut() {
            let outcome = if environment::is_texture(ticket) {
                r.stand
                    .hangar
                    .bitmap_ready(ticket, handle, w, h, &mut r.renderer)
            } else {
                r.atlas.bitmap_ready(ticket, handle, w, h, &mut r.renderer)
            };
            if let Err(e) = outcome {
                host::error(&e)
            }
        }
    })
}
pub fn start(standalone: bool, w: u32, h: u32) {
    match Runtime::new(standalone, w, h) {
        Ok(runtime) => {
            host::status("");
            runtime.sync();
            APP.with(|a| *a.borrow_mut() = Some(runtime));
        }
        Err(e) => host::error(&e),
    }
}
pub fn destroy() {
    APP.with(|a| {
        a.borrow_mut().take();
    });
}
pub fn frame(t: f64) -> u32 {
    APP.with(|a| {
        a.borrow_mut().as_mut().map_or(0, |r| match r.paint(t) {
            Ok(more) => u32::from(more),
            Err(e) => {
                host::error(&e);
                0
            }
        })
    })
}
pub fn resize(w: u32, h: u32) {
    APP.with(|a| {
        if let Some(r) = a.borrow_mut().as_mut() {
            let radius = |w: u32, h: u32| {
                if r.standalone {
                    (1.56 * h as f32 / w as f32).max(1.)
                } else {
                    (1.36 * h as f32 / w as f32).max(1.)
                }
            };
            let old = radius(r.camera.width, r.camera.height);
            r.camera.width = w.max(1);
            r.camera.height = h.max(1);
            r.camera.radius =
                (r.camera.radius * radius(r.camera.width, r.camera.height) / old).clamp(0.23, 175.);
        }
    });
}
pub fn input(k: u32, a: f32, b: f32, c: f32, d: f32) {
    APP.with(|app| {
        if let Some(r) = app.borrow_mut().as_mut() {
            if let Err(e) = r.input(k, a, b, c, d) {
                host::error(&e);
            }
        }
    });
}
