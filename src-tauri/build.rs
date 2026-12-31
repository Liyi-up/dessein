fn main() {
    println!("cargo:rerun-if-changed=src/default_hotkey.c");
    cc::Build::new().file("src/default_hotkey.c").compile("dessein_default_hotkey");
    println!("cargo:rustc-link-lib=framework=Carbon");
    tauri_build::build()
}
