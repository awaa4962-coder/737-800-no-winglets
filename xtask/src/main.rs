//! Reproducible two-entry Rust distribution. All paths are relative to the
//! checkout. Candidate output is deliberately separate from the live site.
mod codec;
mod distribution;
mod source;

use std::{env, error::Error, fs, path::Path, process::Command};
type Result<T> = std::result::Result<T, Box<dyn Error>>;
const TARGET: &str = "wasm32-unknown-unknown";
const CANDIDATE: &str = "target/candidate";

fn run(tool: &str, args: &[&str]) -> Result<()> {
    let status = Command::new(tool)
        .args(args)
        .env("AIRFRAME_CANDIDATE", env::current_dir()?.join(CANDIDATE))
        .status()?;
    if !status.success() {
        return Err(format!("{tool} {args:?} exited with {status}").into());
    }
    Ok(())
}

fn main() {
    if let Err(e) = execute() {
        eprintln!("xtask: {e}");
        std::process::exit(1);
    }
}
fn execute() -> Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    env::set_current_dir(root)?;
    let args: Vec<_> = env::args().skip(1).collect();
    let flags: Vec<_> = args.iter().map(String::as_str).collect();
    match flags.as_slice() {
        ["baseline","check"]=>run("python",&["qa/baseline.py","check"]),
        ["check-wasm"]=>{
            for package in ["airframe-app","engine-app"]{
                run("cargo",&["check","--locked","--target",TARGET,"-p",package])?;
            }
            Ok(())
        },
        ["build",options @ ..] if options.iter().all(|arg|matches!(*arg,"--release"|"--web"|"--offline"|"--source"))=>{
            let out=Path::new(CANDIDATE);
            fs::create_dir_all(out)?;
            let both=!options.contains(&"--web")&&!options.contains(&"--offline");
            let web=both||options.contains(&"--web");
            let offline=both||options.contains(&"--offline");
            let source=options.contains(&"--source");
            if source&&!web{return Err("--source requires --web".into());}
            distribution::build(out,web,offline,source)
        },
        ["audit",options @ ..] if options.iter().all(|arg|matches!(*arg,"--artifacts"|"--privacy"|"--licenses"|"--runtime"))=>{
            let out=Path::new(CANDIDATE);
            distribution::audit(out)?;
            source::audit(out)
        },
        ["verify","--suite",suite @ ("original23"|"legacy8"|"rust17")]=>run("node",&["qa/verify.cjs","--suite",suite]),
        ["compare","--stack",stack @ ("d3d11"|"swiftshader")]=>run("node",&["qa/compare.cjs","--stack",stack]),
        ["evidence","--verify-hashes"]=>{
            let out=Path::new(CANDIDATE);
            distribution::audit(out)?;
            source::audit(out)
        },
        _=>Err("expected baseline check | check-wasm | build [--release --web --offline --source] | audit | verify --suite original23|legacy8|rust17 | compare --stack d3d11|swiftshader | evidence --verify-hashes".into()),
    }
}
