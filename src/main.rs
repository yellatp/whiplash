fn main() {
    if let Err(error) = whiplash::cli::run() {
        eprintln!("error: {error}");
        std::process::exit(error.code);
    }
}
