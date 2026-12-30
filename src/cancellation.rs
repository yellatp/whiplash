use signal_hook::consts::{SIGINT, SIGTERM};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

#[derive(Clone, Default)]
pub struct CancellationToken {
    flag: Arc<AtomicBool>,
}

impl CancellationToken {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
}

pub fn install_signal_handlers(token: &CancellationToken) -> Result<(), String> {
    signal_hook::flag::register(SIGINT, token.flag.clone())
        .map_err(|error| format!("cannot install SIGINT handler: {error}"))?;
    signal_hook::flag::register(SIGTERM, token.flag.clone())
        .map_err(|error| format!("cannot install SIGTERM handler: {error}"))?;
    Ok(())
}
