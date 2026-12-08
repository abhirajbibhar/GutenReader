(() => {
  // Applied before CSS paints to avoid a theme flash.
  try {
    const saved = localStorage.getItem('gutenreader:theme');
    const theme =
      saved === 'light' || saved === 'dark'
        ? saved
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#12100e' : '#f7f2e9';
  } catch {
    /* localStorage may be unavailable; default light theme applies. */
  }
})();
