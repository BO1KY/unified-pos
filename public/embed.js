/*
 * Store widget for an existing website. Add to any page:
 *
 *   <div id="shop"></div>
 *   <script src="https://YOUR-ERP-DOMAIN/embed.js"
 *           data-target="#shop"
 *           data-view="both"></script>
 *
 * data-view: "products" (catalogue with search), "contact" (enquiry form) or "both" (default).
 * The widget draws inside a shadow root, so the host site's CSS cannot change it, and it reads the
 * brand colour from the business profile. It only uses the public API: no cookies, no login.
 */
(function () {
  "use strict";

  var script = document.currentScript;
  if (!script) return;
  var api = new URL(script.src).origin;
  var view = script.getAttribute("data-view") || "both";
  var target = document.querySelector(script.getAttribute("data-target") || "#store");
  if (!target) {
    console.warn("[store widget] data-target was not found on this page");
    return;
  }

  var host = document.createElement("div");
  host.setAttribute("data-store-widget", "");
  target.appendChild(host);
  var root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    "<style>" +
    ":host{display:block;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;line-height:1.45;--brand:#0a7fc7;--brand-dark:#07527f}" +
    "*{box-sizing:border-box}" +
    "h2{font-size:20px;margin:0 0 12px}" +
    "section{margin-bottom:32px}" +
    ".grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}" +
    ".card{background:#fff;border-radius:12px;padding:16px;box-shadow:0 1px 2px rgba(15,23,42,.08);display:flex;flex-direction:column}" +
    ".name{font-weight:600;margin:0 0 4px}" +
    ".sku{font-size:12px;color:#94a3b8;margin:0 0 6px}" +
    ".desc{font-size:14px;color:#64748b;margin:0 0 8px}" +
    ".foot{display:flex;align-items:center;justify-content:space-between;margin-top:auto;padding-top:12px;gap:8px}" +
    ".price{font-weight:700;color:var(--brand-dark)}" +
    ".badge{font-size:12px;border-radius:999px;padding:2px 8px;white-space:nowrap}" +
    ".in{background:#dcfce7;color:#166534}.out{background:#e2e8f0;color:#475569}" +
    "input,textarea{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:9px 10px;font:inherit;margin-top:4px;background:#fff;color:inherit}" +
    "label{display:block;font-size:14px;font-weight:500;margin-bottom:12px}" +
    "button{background:var(--brand);color:#fff;border:0;border-radius:8px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer}" +
    "button:disabled{opacity:.6;cursor:default}" +
    ".search{max-width:320px;margin-bottom:16px}" +
    ".note{font-size:14px;border-radius:8px;padding:10px 12px;margin:0 0 12px}" +
    ".ok{background:#f0fdf4;color:#166534}.err{background:#fef2f2;color:#b91c1c}" +
    ".muted{color:#64748b}" +
    "</style><div class='wrap'></div>";
  var wrap = root.querySelector(".wrap");

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function money(cents, symbol) {
    return (cents < 0 ? "-" : "") + (symbol || "$") + (Math.abs(cents) / 100).toFixed(2);
  }

  // A darker shade of the brand colour, for prices and hover states.
  function darken(hex) {
    var n = parseInt(hex.slice(1), 16);
    function part(shift) {
      return Math.round(((n >> shift) & 255) * 0.64).toString(16).padStart(2, "0");
    }
    return "#" + part(16) + part(8) + part(0);
  }

  function getJson(path, options) {
    return fetch(api + path, options).then(function (res) {
      return res.json().then(function (body) {
        if (!res.ok) throw new Error((body && body.error && body.error.message) || "The shop could not be reached");
        return body.data;
      });
    });
  }

  function productsSection(business, products) {
    var section = el("section");
    section.appendChild(el("h2", null, "Products"));
    var search = el("input", "search");
    search.type = "search";
    search.placeholder = "Search products";
    section.appendChild(search);
    var grid = el("div", "grid");
    section.appendChild(grid);

    function draw(filter) {
      grid.textContent = "";
      var q = (filter || "").trim().toLowerCase();
      var shown = products.filter(function (p) {
        return !q || p.name.toLowerCase().indexOf(q) !== -1;
      });
      if (shown.length === 0) {
        grid.appendChild(el("p", "muted", "No products match your search."));
        return;
      }
      shown.forEach(function (p) {
        var card = el("article", "card");
        card.appendChild(el("h3", "name", p.name));
        card.appendChild(el("p", "sku", "SKU " + p.sku));
        if (p.description) card.appendChild(el("p", "desc", p.description));
        var foot = el("div", "foot");
        foot.appendChild(el("span", "price", money(p.price, business.currencySymbol)));
        foot.appendChild(el("span", "badge " + (p.inStock ? "in" : "out"), p.inStock ? "In stock" : "Out of stock"));
        card.appendChild(foot);
        grid.appendChild(card);
      });
    }
    search.addEventListener("input", function () {
      draw(search.value);
    });
    draw("");
    return section;
  }

  function contactSection() {
    var section = el("section");
    section.appendChild(el("h2", null, "Contact us"));
    var form = el("form");
    var note = el("p", "note");
    note.hidden = true;
    form.appendChild(note);

    function field(labelText, control) {
      var label = el("label", null, labelText + " ");
      label.appendChild(control);
      return label;
    }
    var name = el("input");
    name.name = "name";
    name.required = true;
    var email = el("input");
    email.name = "email";
    email.type = "email";
    email.required = true;
    var message = el("textarea");
    message.name = "message";
    message.rows = 5;
    message.minLength = 5;
    message.required = true;
    form.appendChild(field("Name", name));
    form.appendChild(field("Email", email));
    form.appendChild(field("Message", message));
    var submit = el("button", null, "Send message");
    submit.type = "submit";
    form.appendChild(submit);

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      submit.disabled = true;
      submit.textContent = "Sending…";
      note.hidden = true;
      fetch(api + "/api/v1/inquiries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.value, email: email.value, message: message.value }),
      })
        .then(function (res) {
          return res.json().then(function (body) {
            if (!res.ok) throw new Error((body && body.error && body.error.message) || "Could not send. Please try again.");
            note.className = "note ok";
            note.textContent = "Thanks, we have your message and will reply soon.";
            note.hidden = false;
            form.reset();
          });
        })
        .catch(function (err) {
          note.className = "note err";
          note.textContent = err.message || "Could not send. Please try again.";
          note.hidden = false;
        })
        .then(function () {
          submit.disabled = false;
          submit.textContent = "Send message";
        });
    });
    section.appendChild(form);
    return section;
  }

  function showError(text) {
    wrap.textContent = "";
    wrap.appendChild(el("p", "note err", text));
  }

  Promise.all([getJson("/api/v1/public/business"), getJson("/api/v1/public/products")])
    .then(function (results) {
      var business = results[0];
      var products = results[1];
      if (business.brandColor) {
        host.style.setProperty("--brand", business.brandColor);
        host.style.setProperty("--brand-dark", darken(business.brandColor));
      }
      wrap.textContent = "";
      if (view === "products" || view === "both") wrap.appendChild(productsSection(business, products));
      if (view === "contact" || view === "both") wrap.appendChild(contactSection());
    })
    .catch(function (err) {
      showError(err.message || "The shop could not be loaded right now.");
    });
})();
