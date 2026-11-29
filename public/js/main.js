// Mobile menu

const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.getElementById("nav-links");

function setMenuOpen(open) {
  navToggle.setAttribute("aria-expanded", String(open));
  navLinks.classList.toggle("open", open);
}

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    setMenuOpen(navToggle.getAttribute("aria-expanded") !== "true");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navLinks.classList.contains("open")) {
      setMenuOpen(false);
      navToggle.focus();
    }
  });
}

// Dropdowns

for (const group of document.querySelectorAll(".has-sub")) {
  const button = group.querySelector(".sub-toggle");
  const setOpen = (open) => {
    group.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
  };

  button.addEventListener("click", () => setOpen(!group.classList.contains("open")));

  document.addEventListener("click", (event) => {
    if (!group.contains(event.target)) setOpen(false);
  });

  group.addEventListener("focusout", (event) => {
    if (!group.contains(event.relatedTarget)) setOpen(false);
  });

  group.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && group.classList.contains("open")) {
      event.stopPropagation();
      setOpen(false);
      button.focus();
    }
  });
}

// Accordions: animated, one open at a time

const accordions = [...document.querySelectorAll("details.acc")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const running = new WeakMap();
const DURATION = 320;

const isClosing = (details) => running.get(details)?.closing ?? false;

function animate(details, open) {
  running.get(details)?.animation.cancel();
  running.delete(details);

  if (reduceMotion.matches) {
    details.open = open;
    return;
  }

  const body = details.querySelector(".acc-body");
  details.open = true;
  const height = `${body.scrollHeight}px`;
  const animation = body.animate(
    { height: open ? ["0px", height] : [height, "0px"], opacity: open ? [0, 1] : [1, 0] },
    { duration: DURATION, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
  );
  running.set(details, { animation, closing: !open });

  const finish = () => {
    if (running.get(details)?.animation !== animation) return;
    running.delete(details);
    details.open = open;
  };
  animation.onfinish = finish;
  // Backup for when the finish event is throttled (background tabs)
  setTimeout(finish, DURATION + 50);
}

// While a section above collapses, scroll with it so the clicked heading stays put
function holdInPlace(el) {
  const start = el.getBoundingClientRect().top;
  const until = performance.now() + DURATION + 50;
  const step = () => {
    const shift = el.getBoundingClientRect().top - start;
    if (shift) window.scrollBy({ top: shift, behavior: "instant" });
    if (performance.now() < until) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function openOnly(target) {
  let closingAbove = false;
  for (const details of accordions) {
    if (details !== target && details.open && !isClosing(details)) {
      closingAbove ||= accordions.indexOf(details) < accordions.indexOf(target);
      animate(details, false);
    }
  }
  if (!target.open || isClosing(target)) animate(target, true);
  if (closingAbove && !reduceMotion.matches) holdInPlace(target);
}

for (const details of accordions) {
  details.querySelector("summary").addEventListener("click", (event) => {
    event.preventDefault();
    if (details.open && !isClosing(details)) animate(details, false);
    else openOnly(details);
  });
}

function openFromHash() {
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (accordions.includes(target)) openOnly(target);
}

openFromHash();
window.addEventListener("hashchange", openFromHash);

// Hide the header shadow over blue sections, where it shows as a dark band

const header = document.querySelector(".site-header");
const blueSections = ".page-title, .donate, .footer-bar";
let shadowFrame = 0;

function updateHeaderShadow() {
  shadowFrame = 0;
  const below = document.elementFromPoint(window.innerWidth / 2, header.offsetHeight + 1);
  header.classList.toggle("on-blue", Boolean(below?.closest(blueSections)));
}

if (header) {
  const queue = () => {
    shadowFrame ||= requestAnimationFrame(updateHeaderShadow);
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  updateHeaderShadow();
}
