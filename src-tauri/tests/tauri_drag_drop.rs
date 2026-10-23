use serde_json::Value;

#[test]
fn main_window_allows_frontend_html5_drag_and_drop() {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let windows = config["app"]["windows"].as_array().unwrap();
    let main = windows.iter().find(|window| window["label"] == "main").unwrap();
    assert_eq!(main["dragDropEnabled"], false);
}
