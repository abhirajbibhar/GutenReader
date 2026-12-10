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
    if (meta) meta.content = theme === 'dark' ? '#0b1210' : '#f4f7f4';
  } catch {
    /* localStorage may be unavailable; default light theme applies. */
  }
})();
