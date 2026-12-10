const carousel = document.querySelector("[data-hero-carousel]");

if (carousel) {
  const slides = Array.from(carousel.querySelectorAll(".hero-slide"));
  let activeIndex = slides.findIndex((slide) => slide.classList.contains("is-active"));
  let timer;

  const showSlide = (index) => {
    activeIndex = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const active = i === activeIndex;
      slide.classList.toggle("is-active", active);
      slide.setAttribute("aria-hidden", String(!active));
    });
  };

  const stop = () => {
    window.clearInterval(timer);
    timer = undefined;
  };

  const start = () => {
    stop();
    if (!document.hidden) {
      timer = window.setInterval(() => showSlide(activeIndex + 1), 3000);
    }
  };

  document.addEventListener("visibilitychange", start);

  showSlide(activeIndex < 0 ? 0 : activeIndex);
  start();
}
