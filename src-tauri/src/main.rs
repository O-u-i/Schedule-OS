fn main() {
    match personal_schedule_os_lib::run_reference_cli() {
        Ok(true) => return,
        Ok(false) => {}
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    }
    personal_schedule_os_lib::run();
}
