//! Runtime boundary for optional environments. All input and occupation rules stay
//! on the Rust side. The host only transports events and requested bytes.
use super::*;
use geometry::{add, dot, scale, sub, unit};
#[derive(Default)]
pub(super) struct Stand {
    pub env: u32,
    pub hangar: environment::Hangar,
    receive: host::ReceiveBuffer,
    pub(super) apron: Option<apron::Apron>,
    meshes: Vec<gfx::MeshId>,
    gesture: Option<(f32, f32, f32, bool)>,
}
impl Stand {
    pub(super) fn restore(&mut self, r: &mut Renderer) -> Result<(), String> {
        self.meshes.clear();
        self.gesture = None;
        self.hangar = Default::default();
        if self.env == 1 {
            self.hangar.request();
        }
        if let Some(a) = &self.apron {
            for (i, p) in a.parts.iter().enumerate() {
                self.meshes.push(r.upload_streams(
                    &p.mesh,
                    &[],
                    &[],
                    gfx::Primitive::Triangles,
                    a.dynamic(i),
                )?);
            }
        }
        Ok(())
    }
    pub fn occupied(&self, id: &str) -> bool {
        self.apron.as_ref().is_some_and(|a| a.occupied(id))
    }
    fn enter(&mut self, r: &mut Renderer, env: u32) -> Result<(), String> {
        if env == 1 {
            self.hangar.request();
        }
        if env == 2 && self.apron.is_none() {
            let a = apron::Apron::default();
            for (i, p) in a.parts.iter().enumerate() {
                match r.upload_streams(&p.mesh, &[], &[], gfx::Primitive::Triangles, a.dynamic(i)) {
                    Ok(key) => self.meshes.push(key),
                    Err(e) => {
                        for m in self.meshes.drain(..) {
                            r.remove(m);
                        }
                        return Err(format!("{}: {}", p.id, e));
                    }
                }
            }
            self.apron = Some(a);
        }
        if env != 2 {
            self.gesture = None;
            if let Some(a) = &mut self.apron {
                a.cancel();
            }
        }
        self.env = env;
        host::dom(
            "#apron-workbench,#walk-apron-stations",
            "hidden",
            if env == 2 { "false" } else { "true" },
        );
        for i in 0..3 {
            host::dom(
                &format!("[data-action='90'][data-value='{i}']"),
                "aria-pressed",
                if i == env { "true" } else { "false" },
            );
        }
        Ok(())
    }
    pub fn render(
        &self,
        frame: &mut Frame,
        draws: &mut Vec<Draw>,
        r: &mut Renderer,
    ) -> Result<(), String> {
        if self.env == 1 {
            frame.panorama = self.hangar.panorama();
        }
        if self.env != 2 {
            return Ok(());
        }
        let Some(a) = &self.apron else { return Ok(()) };
        frame.clear = if a.dusk {
            [0.12, 0.16, 0.25, 1.]
        } else {
            [0.69, 0.82, 0.91, 1.]
        };
        frame.fog = Some(([frame.clear[0], frame.clear[1], frame.clear[2]], 55., 160.));
        if a.dusk {
            frame.sky = [0.13, 0.17, 0.25];
            frame.ground = [0.11, 0.12, 0.16];
            frame.environment = 0.22;
            for l in &mut frame.lights {
                l.radiance = l.radiance.map(|v| v * 0.27);
            }
        }
        for (i, (p, &key)) in a.parts.iter().zip(&self.meshes).enumerate() {
            if p.opacity <= 0. || (p.id.starts_with("apron/terminal") && frame.eye[0] < -37.) {
                continue;
            }
            if a.dynamic(i) {
                r.update_vertices(key, &p.mesh.positions, &p.mesh.normals)?;
            }
            let mut d = Draw::from_part(key, p);
            let id = p.id.as_str();
            if id.starts_with("apron/tank-") {
                d.material = d.material.transparent(0.61);
                d.material.depth_test = false;
                d.order = 12;
            }
            if id.starts_with("apron/flood") {
                d.material.depth_write = false;
            }
            if id.starts_with("apron/valve-")
                || id == "apron/mast-lamps"
                || id.contains("/lamp-")
                || id.starts_with("apron/magnet/")
            {
                d.material.shading = gfx::Shading::Unlit;
            }
            d.cast_shadow = false;
            d.material.face = gfx::Face::Both;
            draws.push(d);
        }
        Ok(())
    }
    fn feedback(a: &mut apron::Apron, check: Result<(), &'static str>) {
        if let Err(msg) = check {
            a.message = msg;
        }
        a.sync_ui();
    }
    pub fn input(
        &mut self,
        cam: &Camera,
        walk: &navigation::Walk,
        e: (u32, f32, f32, f32, f32),
    ) -> bool {
        if self.env != 2 {
            return false;
        }
        let Some(a) = &mut self.apron else {
            return false;
        };
        let (k, x, y, button, id) = e;
        if k == 4
            || k == 9
            || (k == 6 && x == 82.)
            || (k == 1 && button == 2. && a.held().is_some())
        {
            let holding = a.held().is_some();
            a.cancel();
            self.gesture = None;
            return holding && k != 9;
        }
        if walk.active {
            if (k == 6 && x == 69.) || (k == 1 && button == 0. && a.held().is_some()) {
                let check = a.interact(walk.eye().map(f64::from));
                Self::feedback(a, check);
                return true;
            }
            return false;
        }
        if !(1..=3).contains(&k) {
            return false;
        }
        if k != 1 && !self.gesture.is_some_and(|g| g.0 == id) {
            return false;
        }
        let eye = cam.eye().map(f64::from);
        let axis = unit(sub(cam.target.map(f64::from), eye));
        let ray = cam.ray([x, y]).map(f64::from);
        if k == 1 && button == 0. {
            if a.held().is_some() {
                self.gesture = Some((id, x, y, true));
            } else if let Some((i, _)) = a.hit(eye, ray) {
                let check = a.grab(i);
                Self::feedback(a, check);
                self.gesture = Some((id, x, y, false));
            }
        }
        if let Some((p, s, t, drag)) = self.gesture {
            if id != p {
                return true;
            }
            let moved = drag || (s - x).hypot(t - y) > 4.;
            if let Some(i) = a.held().filter(|_| moved) {
                let distance = dot(sub(a.target(i), eye), axis) / dot(ray, axis).max(0.01);
                a.drag(add(eye, scale(ray, distance)));
                if k == 3 {
                    let check = a.release();
                    Self::feedback(a, check);
                }
            }
            self.gesture = if k == 3 { None } else { Some((p, s, t, moved)) };
            return true;
        }
        false
    }
}
impl Runtime {
    pub(super) fn station_command(&mut self, action: u32, v: f32) -> Result<(), String> {
        if action == 90 {
            self.stand.enter(&mut self.renderer, v as u32)?;
            self.walk.apron = self.stand.env == 2;
            if !self.walk.active {
                self.camera.home(self.standalone);
            }
            if self.stand.env == 2 {
                self.camera.yaw = 0.48;
                self.camera.pitch = 0.46;
            }
            self.revision += 1;
            return Ok(());
        }
        if self.stand.env != 2 {
            return Ok(());
        }
        let Some(a) = &mut self.stand.apron else {
            return Ok(());
        };
        if (180..=188).contains(&action) {
            let (at, r, yaw, pitch) = a.focus((action - 180) as usize);
            self.walk.leave();
            self.ui.walk(&self.walk);
            self.camera.set(at.map(|x| x as f32), r, yaw, pitch);
        } else if (190..=193).contains(&action) {
            let i = [0, 4, 1, 7][(action - 190) as usize];
            let at = if i < 6 { a.tip(i) } else { a.focus(i).0 };
            self.walk.place(
                [at[0] as f32 - 0.85, at[2] as f32 - 1.25],
                at.map(|x| x as f32),
                false,
            );
            self.ui.walk(&self.walk);
        } else {
            let check = a.command(action, v);
            Stand::feedback(a, check);
        }
        Ok(())
    }
    pub(super) fn station_tick(&mut self, dt: f64) -> Result<bool, String> {
        if self.stand.env != 2 {
            return Ok(self.walk.update(dt));
        }
        let Some(a) = &mut self.stand.apron else {
            return Ok(false);
        };
        let dir = unit(sub(
            self.walk.look().map(f64::from),
            self.walk.eye().map(f64::from),
        ));
        let moved = self.walk.update_with(dt, |x, y, z| {
            a.held().is_none() || a.carry([x as f64, y as f64, z as f64], dir)
        });
        if self.walk.active && a.held().is_some() {
            a.carry(self.walk.eye().map(f64::from), dir);
        }
        for id in apron::PANELS {
            let p = if let Some(n) = crate::doors::Doors::index(id) {
                &self.doors.motion[n]
            } else if let Some(n) = service::PANELS.iter().position(|p| p.id == id) {
                &self.panels[n]
            } else {
                continue;
            };
            a.set_open(
                id,
                if p.target > 0. {
                    p.position >= 1.
                } else {
                    p.position > 0.
                },
            );
        }
        let mut busy = a.update(dt) || moved;
        let requests = a.panels();
        for (id, to) in requests {
            let i = if let Some(n) = crate::doors::Doors::index(id) {
                n
            } else if let Some(n) = service::PANELS.iter().position(|p| p.id == id) {
                n + 11
            } else {
                continue;
            };
            let value = if to { 1. } else { 0. };
            let old = if i < 11 {
                self.doors.motion[i].target
            } else {
                self.panels[i - 11].target
            };
            if old == value {
                continue;
            }
            if to {
                self.ensure(i)?;
            }
            if i < 11 {
                self.doors.motion[i].target = value;
            } else {
                self.panels[i - 11].target = value;
            }
            self.sync();
            busy = true;
        }
        Ok(busy)
    }
}
pub fn asset_alloc(len: usize) -> *mut u8 {
    APP.with(|a| {
        a.borrow_mut()
            .as_mut()
            .map_or(std::ptr::null_mut(), |r| r.stand.receive.allocate(len))
    })
}
pub fn asset_done(ticket: u32, ptr: *mut u8, len: usize) {
    APP.with(|a| {
        if let Some(r) = a.borrow_mut().as_mut() {
            let Some(bytes) = r.stand.receive.take(ptr, len) else {
                host::status("无法读取机库资源。");
                return;
            };
            let result = r
                .stand
                .hangar
                .receive(ticket, &bytes, &mut r.renderer)
                .and_then(|parts| {
                    if !parts.is_empty() {
                        let mut m = Assembly::upload(&mut r.renderer, parts, None, false, false)?;
                        m.group = Group::Hangar;
                        r.models.push(m);
                        r.revision += 1;
                    }
                    Ok::<(), String>(())
                });
            if let Err(e) = result {
                host::error(&e);
            }
        }
    });
}
