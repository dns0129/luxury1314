const heading = document.getElementById("manifesto");
const firstSlide = heading.firstElementChild;
const slides = [firstSlide];

for (const [first, second, lead, accent] of [
  ["同一款經典，", "到了你肩上，", "就有了", "你的樣子"],
  ["第一眼就喜歡，", "很多年以後，", "出門還是", "想背它"],
]) {
  const slide = firstSlide.cloneNode(true);
  const [top, middle, bottom] = slide.children;
  top.textContent = first;
  middle.textContent = second;
  const emphasis = document.createElement("em");
  emphasis.textContent = accent;
  bottom.replaceChildren(lead, emphasis, "。");
  slide.setAttribute("aria-hidden", "true");
  heading.append(slide);
  slides.push(slide);
}

let active = 0;
let visible = false;
let timer;

function schedule() {
  clearTimeout(timer);
  if (visible && !document.hidden) timer = setTimeout(advance, 4000);
}

function advance() {
  const previous = slides[active];
  previous.classList.remove("is-entering");
  previous.classList.add("is-leaving");
  previous.setAttribute("aria-hidden", "true");

  active = (active + 1) % slides.length;
  const next = slides[active];
  next.classList.remove("is-leaving");
  next.removeAttribute("aria-hidden");
  next.classList.add("is-entering");
  schedule();
}

heading.addEventListener("animationend", event => {
  if (event.animationName === "manifesto-exit") event.target.classList.remove("is-leaving");
});

new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting && entry.intersectionRatio >= .4;
  schedule();
}, { threshold: [0, .4] }).observe(heading);
document.addEventListener("visibilitychange", schedule);
