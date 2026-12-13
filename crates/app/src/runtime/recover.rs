//! WebGL context replacement. Keep the live Rust scene, poses, camera and
//! lesson intact. Rebuild only the GPU projection of that state.
use super::*;

pub fn context_lost() {
    APP.with(|app| {
        let mut slot = app.borrow_mut();
        let Some(r) = slot.as_mut() else { return };
        // Do not integrate the elapsed outage into a moving mechanism.
        r.last = None;
        r.draws.clear();
        r.settle = Default::default();
        r.finish = Default::default();
        r.flow_key = None;
        r.streams = None;
        r.camera.gesture(9, 0., 0., 0., 0.);
        #[cfg(feature = "aircraft")]
        {
            r.walk_press = None;
            r.walk.input(9, 0., 0., 0., 0.);
            // Fresh queue generation rejects replies from the retired worker.
            r.detail = Default::default();
            r.models.retain(|m| m.group != Group::Hangar);
            r.stencil = None;
            r.outline = Default::default();
        }
    });
}

impl Runtime {
    fn recover(&mut self) -> Result<(), String> {
        let r = &mut self.renderer;
        r.restore()?;
        self.finish.set_extreme(self.supersampled.is_some(), r);
        #[cfg(feature = "aircraft")]
        {
            let livery = self.atlas.current();
            // Preserve its monotonic request sequence rather than replacing
            // the atlas with a fresh one whose first ticket might collide.
            self.atlas.dispose(r);
            self.atlas.init_profile(r, airframe::height)?;
            self.atlas.set(livery, r);
            self.atlas.set_extreme(self.supersampled.is_some(), r);
            r.prepare_wing()?;
            self.wing =
                r.upload_rgba(768, 224, &airframe::engravings::atlas(), Default::default())?;
            if self.placards.is_some() {
                self.placards =
                    Some(r.upload_rgba(1024, 480, &cabin::placard_rgba(), Default::default())?);
            }
            self.stand.restore(r)?;
        }
        for m in &mut self.models {
            #[cfg(feature = "aircraft")]
            let shade = if matches!(m.group, Group::Interior(_)) {
                contact::Occlusion::build(&m.parts)
            } else {
                None
            };
            for (p, d) in m.parts.iter_mut().zip(&mut m.template) {
                #[cfg(feature = "aircraft")]
                let tint = shade.as_ref().map_or_else(Vec::new, |a| a.colors(p));
                #[cfg(not(feature = "aircraft"))]
                let tint = Vec::new();
                d.mesh = r.upload_streams(&p.mesh, &tint, &[], gfx::Primitive::Triangles, false)?;
                d.shadow_mesh = None;
                // Rebuild latched groups from their neutral pose even if
                // context loss interrupted reverse thrust. The first paint
                // recomputes the live poses from the preserved controllers.
                if crate::closed::member(&p.id) {
                    p.model = d.model;
                }
                #[cfg(feature = "aircraft")]
                if p.id == "flight-deck-displays" {
                    d.material.albedo = Some(r.upload_rgba(
                        1256,
                        416,
                        &airframe::flightdeck::displays(),
                        Default::default(),
                    )?);
                }
            }
            m.latched = crate::closed::upload(r, &m.parts)?;
        }
        self.revision = self.revision.wrapping_add(1);
        r.request_warmup();
        self.sync();
        Ok(())
    }
}

pub fn context_restored() {
    APP.with(|app| {
        let mut slot = app.borrow_mut();
        let Some(r) = slot.as_mut() else { return };
        if let Err(e) = r.recover() {
            // No half-rebuilt frame may reach the renderer.
            slot.take();
            host::error(&format!("图形资源恢复失败，请刷新页面。{e}"));
        }
    });
}
