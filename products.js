/**
 * KKEOPI Specialty Food Cart — Menu, Customizer & Checkout System
 */

document.addEventListener("DOMContentLoaded", () => {
    // Customer pages use lightweight CSS motion instead of a full-screen canvas.
    initSlidingNavIndicator();
    initMobileNavigation();
    const applyMenuFilters = initCategoryFilters();
    initCustomizerModalSystem();
    initCheckoutAndCartSystem();
    initGoogleAuthIntegration();
    initLiveMenuSync(applyMenuFilters);
});

/* ==========================================================================
   GLOBAL CART STATE
   ========================================================================== */
const cartStorageKey = 'kkeopi-bag-v1';
let cartItems = (() => {
    try {
        const saved = JSON.parse(localStorage.getItem(cartStorageKey) || '[]');
        return Array.isArray(saved) ? saved.filter(item => item && typeof item.productId === 'string' && Number.isFinite(item.unitPrice) && Number.isInteger(item.qty) && item.qty > 0) : [];
    } catch { return []; }
})();
let checkoutItems = null; // A direct purchase never mutates the shopping bag.
let checkoutSource = 'bag';
const favoriteStorageKey = "kkeopi-favorites-v1";
const favoriteIds = new Set((() => {
    try {
        const saved = JSON.parse(localStorage.getItem(favoriteStorageKey) || "[]");
        return Array.isArray(saved) ? saved.filter(id => typeof id === "string") : [];
    } catch { return []; }
})());
let menuProducts = null;
let menuState = 'loading';
let refreshMenu;

function canOrderProduct(product) {
    return menuState === 'ready' && product?.is_available === true;
}

// Temporary active customizer session state
let activeCustomizerState = {
    mode: "add", // "add" or "edit"
    cartIndex: -1,
    productId: "",
    basePrice: 150,
    title: "",
    category: "signature",
    type: "coffee",
    img: "",
    desc: "",
    size: "Regular",
    sizeExtra: 0,
    milk: "Whole Milk",
    milkExtra: 0,
    sugar: "50%",
    ice: "Regular Ice",
    serve: "Warm Toasted",
    addons: [], // array of { name, price }
    note: "",
    qty: 1
};

/* ==========================================================================
   1. LIQUID CANVAS RIPPLE EFFECT
   ========================================================================== */
function initLiquidCanvasEffect() {
    const canvas = document.getElementById("coffeeRippleCanvas");
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    window.addEventListener("resize", () => {
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
    });

    const ripples = [];

    class Ripple {
        constructor(x, y) {
            this.x = x;
            this.y = y;
            this.radius = 2;
            this.maxRadius = 38;
            this.alpha = 0.35;
            this.speed = 1.2;
        }

        update() {
            this.radius += this.speed;
            this.alpha -= 0.012;
            return this.alpha > 0;
        }

        draw(context) {
            context.save();
            context.beginPath();
            context.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
            context.strokeStyle = `rgba(184, 133, 87, ${this.alpha})`;
            context.lineWidth = 1.5;
            context.stroke();
            context.restore();
        }
    }

    let lastTime = 0;
    window.addEventListener("mousemove", (e) => {
        const now = performance.now();
        if (now - lastTime > 60) {
            ripples.push(new Ripple(e.clientX, e.clientY));
            lastTime = now;
        }
    });

    function loop() {
        ctx.clearRect(0, 0, width, height);
        for (let i = ripples.length - 1; i >= 0; i--) {
            if (ripples[i].update()) {
                ripples[i].draw(ctx);
            } else {
                ripples.splice(i, 1);
            }
        }
        requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
}

/* ==========================================================================
   2. SLIDING PILL NAVIGATION INDICATOR
   ========================================================================== */
function initSlidingNavIndicator() {
    const navWrapper = document.querySelector(".nav-links-wrapper");
    const pill = document.getElementById("navPill");
    const navList = document.getElementById("navList");

    if (!navWrapper || !pill || !navList) return;

    const navItems = navList.querySelectorAll("li");
    let activeItem = navList.querySelector("li.active") || navItems[0];

    function movePillTo(element) {
        if (!element) return;
        const rect = element.getBoundingClientRect();
        const parentRect = navWrapper.getBoundingClientRect();

        const offsetLeft = rect.left - parentRect.left;
        const itemWidth = rect.width;

        pill.style.opacity = "1";
        pill.style.width = `${itemWidth}px`;
        pill.style.transform = `translateX(${offsetLeft}px)`;
    }

    if (activeItem) {
        setTimeout(() => movePillTo(activeItem), 80);
    }

    navItems.forEach(item => {
        item.addEventListener("mouseenter", () => movePillTo(item));
        item.addEventListener("mouseleave", () => {
            if (activeItem) movePillTo(activeItem);
        });
    });
}

/* ==========================================================================
   3. MOBILE NAVIGATION DRAWER
   ========================================================================== */
function initMobileNavigation() {
    const mobileMenuBtn = document.getElementById("mobileMenuBtn");
    const mobileDrawer = document.getElementById("mobileDrawer");
    const drawerClose = document.getElementById("drawerClose");
    const drawerBackdrop = document.getElementById("drawerBackdrop");

    function openDrawer() {
        if (mobileDrawer) mobileDrawer.classList.add("open");
        document.body.style.overflow = "hidden";
    }

    function closeDrawer() {
        if (mobileDrawer) mobileDrawer.classList.remove("open");
        document.body.style.overflow = "";
    }

    if (mobileMenuBtn) mobileMenuBtn.addEventListener("click", openDrawer);
    if (drawerClose) drawerClose.addEventListener("click", closeDrawer);
    if (drawerBackdrop) drawerBackdrop.addEventListener("click", closeDrawer);
}

/* ==========================================================================
   4. CATEGORY FILTERS
   ========================================================================== */
function initCategoryFilters() {
    const filters = document.querySelectorAll('.category-filters .filter-chip');
    const search = document.getElementById('menuSearch');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const emptyTitle = document.getElementById('menuEmptyTitle');
    const emptyDesc = document.getElementById('menuEmptyDesc');
    const apply = () => {
        const category = document.querySelector('.filter-chip.active')?.dataset.filter || 'all';
        const rawQuery = search?.value.trim() || '';
        const query = rawQuery.toLowerCase();
        if (clearSearchBtn) clearSearchBtn.hidden = rawQuery.length === 0;
        let count = 0;
        document.querySelectorAll('.products-grid .cart-card').forEach(card => {
            const visible = (category === 'all' || card.dataset.category === category) &&
                (card.dataset.title + ' ' + card.querySelector('.desc')?.textContent).toLowerCase().includes(query);
            card.style.display = visible ? 'flex' : 'none';
            if (visible) count++;
        });
        filters.forEach(chip => chip.setAttribute('aria-pressed', String(chip.classList.contains('active'))));
        const status = document.getElementById('menuResults');
        const emptyCatalog = menuProducts?.size === 0;
        if (status) status.textContent = menuState === 'loading' ? 'Loading menu…'
            : menuState === 'error' ? 'Could not load the menu.'
            : emptyCatalog ? 'No menu items are listed yet.'
            : `${menuState === 'preview' ? 'Menu preview · ' : ''}${count} ${count === 1 ? 'item' : 'items'}${rawQuery ? ` matching “${rawQuery}”` : ''}`;
        const empty = document.getElementById('menuEmpty');
        if (empty) {
            empty.hidden = !menuProducts || emptyCatalog || count !== 0;
            if (!empty.hidden && emptyTitle && emptyDesc) {
                emptyTitle.textContent = rawQuery
                    ? `No items matched “${rawQuery}”`
                    : 'No items in this category yet';
                emptyDesc.textContent = rawQuery
                    ? 'Try a different keyword or show all drinks and pastries.'
                    : 'Switch categories or show all items to explore the menu.';
            }
        }
    };
    filters.forEach(chip => chip.addEventListener('click', () => {
        filters.forEach(c => c.classList.toggle('active', c === chip));
        apply();
    }));
    search?.addEventListener('input', apply);
    clearSearchBtn?.addEventListener('click', () => {
        if (search) search.value = '';
        apply();
        search?.focus();
    });
    document.getElementById('resetMenu')?.addEventListener('click', () => {
        if (search) search.value = '';
        filters.forEach(chip => chip.classList.toggle('active', chip.dataset.filter === 'all'));
        apply();
        search?.focus();
    });
    const category = new URLSearchParams(location.search).get('category');
    const initial = Array.from(filters).find(chip => chip.dataset.filter === category);
    if (initial) initial.click();
    apply();
    return apply;
}

/* ==========================================================================
   5. QUICK CARD CHIPS & QUANTITY STEPPERS
   ========================================================================== */
function initCardChipInteractions(card) {
    card.addEventListener("click", event => {
        const button = event.target.closest(".quantity button, .quick-custom-preview .chip");
        if (!button || button.disabled) return;
        event.stopPropagation();
        if (button.matches(".chip")) {
            const chips = button.closest(".chips");
            chips.querySelectorAll(".chip").forEach(chip => chip.classList.toggle("active", chip === button));
            if (chips.matches(".size-chips")) {
                card.querySelector(".price-tag").textContent = `₱${Number(card.dataset.basePrice) + Number(button.dataset.extra)}`;
            }
        } else {
            const count = card.querySelector(".quantity span");
            count.textContent = Math.max(1, Number(count.textContent) + (button.matches(".plus") ? 1 : -1));
        }
    });
}

/* ==========================================================================
   6. ITEM CUSTOMIZER MODAL SYSTEM (For both Menu & In-Cart Editing)
   ========================================================================== */
function initCustomizerModalSystem() {
    const modal = document.getElementById("customizerModal");
    const backdrop = document.getElementById("customizerBackdrop");
    const closeBtn = document.getElementById("customizerCloseBtn");
    const saveBtn = document.getElementById("custSaveBtn");
    const minusBtn = document.getElementById("custMinusBtn");
    const plusBtn = document.getElementById("custPlusBtn");
    const qtySpan = document.getElementById("custQtyCount");

    // Close handlers
    function closeCustomizer() {
        if (modal) modal.classList.remove("open");
        if (backdrop) backdrop.classList.remove("open");
    }

    if (closeBtn) closeBtn.addEventListener("click", closeCustomizer);
    if (backdrop) backdrop.addEventListener("click", closeCustomizer);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && modal && modal.classList.contains("open")) {
            closeCustomizer();
        }
    });

    // Quantity handlers in customizer
    if (minusBtn && plusBtn && qtySpan) {
        minusBtn.addEventListener("click", () => {
            if (activeCustomizerState.qty > 1) {
                activeCustomizerState.qty--;
                qtySpan.textContent = activeCustomizerState.qty;
                updateCustomizerLivePrice();
            }
        });

        plusBtn.addEventListener("click", () => {
            activeCustomizerState.qty++;
            qtySpan.textContent = activeCustomizerState.qty;
            updateCustomizerLivePrice();
        });
    }

    // Option Button Click Listeners inside Customizer
    document.querySelectorAll(".customizer-modal .opt-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const type = btn.getAttribute("data-type");
            const val = btn.getAttribute("data-val") || "";
            const price = parseInt(btn.getAttribute("data-price") || "0", 10);

            // Deactivate sibling buttons of same type
            const parent = btn.parentElement;
            if (parent) {
                parent.querySelectorAll(`.opt-btn[data-type="${type}"]`).forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
            }

            if (type === "size") {
                activeCustomizerState.size = val;
                activeCustomizerState.sizeExtra = price;
            } else if (type === "milk") {
                activeCustomizerState.milk = val;
                activeCustomizerState.milkExtra = price;
            } else if (type === "sugar") {
                activeCustomizerState.sugar = val;
            } else if (type === "ice") {
                activeCustomizerState.ice = val;
            } else if (type === "serve") {
                activeCustomizerState.serve = val;
            }

            updateCustomizerLivePrice();
        });
    });

    // Addons Checkbox Listeners
    document.querySelectorAll("#custAddonsList input[type='checkbox']").forEach(chk => {
        chk.addEventListener("change", () => {
            const name = chk.getAttribute("data-name") || "";
            const price = parseInt(chk.getAttribute("data-price") || "0", 10);

            if (chk.checked) {
                if (!activeCustomizerState.addons.some(a => a.name === name)) {
                    activeCustomizerState.addons.push({ name, price });
                }
            } else {
                activeCustomizerState.addons = activeCustomizerState.addons.filter(a => a.name !== name);
            }

            updateCustomizerLivePrice();
        });
    });

    // Note input change listener
    const noteInput = document.getElementById("custItemNote");
    if (noteInput) {
        noteInput.addEventListener("input", (e) => {
            activeCustomizerState.note = e.target.value;
        });
    }

    // Save / Add Button in Customizer
    if (saveBtn) {
        saveBtn.addEventListener("click", () => {
            if (saveCustomizerState()) closeCustomizer();
        });
    }

    // Wire Card "Customize" Trigger Buttons & Photo/Title Clicks
    document.querySelector(".products-grid")?.addEventListener("click", event => {
        const customizeBtn = event.target.closest(".customize-trigger-btn");
        if (customizeBtn && !customizeBtn.disabled) {
            openCustomizerForCard(customizeBtn.closest(".cart-card"));
            return;
        }
        if (event.target.closest("button")) return;
        const previewTarget = event.target.closest(".cart-img-wrap, .name-row h2");
        if (previewTarget) {
            const card = previewTarget.closest(".cart-card");
            if (card && canOrderProduct(menuProducts?.get(card.dataset.productId))) {
                openCustomizerForCard(card);
            }
        }
    });
}

function openCustomizerForCard(card, mode = "add") {
    const title = card.getAttribute("data-title") || card.querySelector("h2")?.textContent || "Drink";
    const productId = card.dataset.productId;
    const basePrice = Number(card.dataset.basePrice);
    const category = card.getAttribute("data-category") || "signature";
    const type = card.getAttribute("data-type") || (category === "pastries" ? "pastry" : "coffee");
    const img = card.querySelector("img")?.src || "";
    const desc = card.querySelector(".desc")?.textContent || "";

    // Read current quick selections from card
    const activeSize = card.querySelector(".size-chips .chip.active");
    const sizeVal = activeSize ? (activeSize.getAttribute("data-size") || activeSize.textContent.split(" ")[0]) : "Regular";
    const sizeExtra = activeSize ? parseInt(activeSize.getAttribute("data-extra") || "0", 10) : 0;

    const isPastry = category === "pastries" || type === "pastry";
    const activeSugar = card.querySelector(".sugar-chips .chip.active");
    const sugarVal = activeSugar
        ? (activeSugar.getAttribute("data-sugar") || activeSugar.textContent)
        : (isPastry ? "Warm Toasted" : "50%");

    const cardQty = parseInt(card.querySelector(".quantity span")?.textContent || "1", 10);

    activeCustomizerState = {
        mode,
        cartIndex: -1,
        productId,
        basePrice,
        title,
        category,
        type,
        img,
        desc,
        size: sizeVal,
        sizeExtra: sizeExtra,
        milk: "Whole Milk",
        milkExtra: 0,
        sugar: isPastry ? "50%" : sugarVal,
        ice: "Regular Ice",
        serve: isPastry ? sugarVal : "Warm Toasted",
        addons: [],
        note: "",
        qty: cardQty
    };

    populateCustomizerUI();
    showCustomizerModal();
}

function openCustomizerForCartItem(index) {
    const item = cartItems[index];
    if (!item) return;

    activeCustomizerState = {
        mode: "edit",
        cartIndex: index,
        productId: item.productId,
        basePrice: item.basePrice || item.unitPrice,
        title: item.title,
        category: item.category || "signature",
        type: item.type || (item.category === "pastries" ? "pastry" : "coffee"),
        img: item.img,
        desc: item.desc || "Custom handcrafted selection",
        size: item.size || "Regular",
        sizeExtra: item.sizeExtra || 0,
        milk: item.milk || "Whole Milk",
        milkExtra: item.milkExtra || 0,
        sugar: item.sugar || "50%",
        ice: item.ice || "Regular Ice",
        serve: item.serve || "Warm Toasted",
        addons: [...(item.addons || [])],
        note: item.note || "",
        qty: item.qty || 1
    };

    populateCustomizerUI();
    showCustomizerModal();
}

function populateCustomizerUI() {
    const itemTitle = document.getElementById("customizerItemTitle");
    const itemImg = document.getElementById("customizerItemImg");
    const itemDesc = document.getElementById("customizerItemDesc");
    const qtySpan = document.getElementById("custQtyCount");
    const noteInput = document.getElementById("custItemNote");
    const sizeSection = document.getElementById("custSizeSection");
    const milkSection = document.getElementById("custMilkSection");
    const sugarSection = document.getElementById("custSugarSection");
    const iceSection = document.getElementById("custIceSection");
    const pastrySection = document.getElementById("custPastrySection");
    const addonsSection = document.getElementById("custAddonsSection");

    if (itemTitle) itemTitle.textContent = activeCustomizerState.title;
    if (itemImg) itemImg.src = activeCustomizerState.img;
    if (itemDesc) itemDesc.textContent = activeCustomizerState.desc;
    if (qtySpan) qtySpan.textContent = activeCustomizerState.qty;
    if (noteInput) noteInput.value = activeCustomizerState.note;

    // Toggle drink vs pastry sections
    const isPastry = activeCustomizerState.category === "pastries" || activeCustomizerState.type === "pastry";
    if (isPastry) {
        if (sizeSection) sizeSection.style.display = "none";
        if (milkSection) milkSection.style.display = "none";
        if (sugarSection) sugarSection.style.display = "none";
        if (iceSection) iceSection.style.display = "none";
        if (addonsSection) addonsSection.style.display = "none";
        if (pastrySection) pastrySection.style.display = "flex";
    } else {
        if (sizeSection) sizeSection.style.display = "flex";
        if (milkSection) milkSection.style.display = activeCustomizerState.title.includes("Americano") ? "none" : "flex";
        if (sugarSection) sugarSection.style.display = "flex";
        if (iceSection) iceSection.style.display = "flex";
        if (addonsSection) addonsSection.style.display = "flex";
        if (pastrySection) pastrySection.style.display = "none";
    }

    // Set active option buttons
    document.querySelectorAll("#custSizeOptions .opt-btn").forEach(btn => {
        const val = btn.getAttribute("data-val");
        btn.classList.toggle("active", val === activeCustomizerState.size);
    });

    document.querySelectorAll("#custMilkOptions .opt-btn").forEach(btn => {
        const val = btn.getAttribute("data-val");
        btn.classList.toggle("active", val === activeCustomizerState.milk);
    });

    document.querySelectorAll("#custSugarOptions .opt-btn").forEach(btn => {
        const val = btn.getAttribute("data-val");
        btn.classList.toggle("active", val === activeCustomizerState.sugar);
    });

    document.querySelectorAll("#custIceOptions .opt-btn").forEach(btn => {
        const val = btn.getAttribute("data-val");
        btn.classList.toggle("active", val === activeCustomizerState.ice);
    });

    document.querySelectorAll("#custPastryOptions .opt-btn").forEach(btn => {
        const val = btn.getAttribute("data-val");
        btn.classList.toggle("active", val === activeCustomizerState.serve);
    });

    // Check addons
    document.querySelectorAll("#custAddonsList input[type='checkbox']").forEach(chk => {
        const name = chk.getAttribute("data-name");
        chk.checked = activeCustomizerState.addons.some(a => a.name === name);
    });

    updateCustomizerLivePrice();
}

function updateCustomizerLivePrice() {
    const livePriceEl = document.getElementById("customizerLivePrice");
    const saveBtnText = document.getElementById("custSaveBtnText");

    const isPastry = activeCustomizerState.category === "pastries" || activeCustomizerState.type === "pastry";
    let addonsTotal = activeCustomizerState.addons.reduce((sum, a) => sum + a.price, 0);
    
    let unitPrice = activeCustomizerState.basePrice;
    if (!isPastry) {
        unitPrice += activeCustomizerState.sizeExtra + activeCustomizerState.milkExtra + addonsTotal;
    }

    const totalPrice = unitPrice * activeCustomizerState.qty;

    if (livePriceEl) livePriceEl.textContent = `₱${unitPrice}`;
    if (saveBtnText) {
        if (activeCustomizerState.mode === "edit") {
            saveBtnText.textContent = `Update Item in Bag — ₱${totalPrice}`;
        } else if (activeCustomizerState.mode === "buy") {
            saveBtnText.textContent = `Continue to Checkout — ₱${totalPrice}`;
        } else {
            saveBtnText.textContent = `Add to Bag — ₱${totalPrice}`;
        }
    }
}

function showCustomizerModal() {
    const modal = document.getElementById("customizerModal");
    const backdrop = document.getElementById("customizerBackdrop");
    if (modal) modal.classList.add("open");
    if (backdrop) backdrop.classList.add("open");
}

function saveCustomizerState() {
    const product = menuProducts?.get(activeCustomizerState.productId);
    if (!canOrderProduct(product)) {
        showToast("This item is no longer available.");
        return false;
    }
    if (Number(product.price) !== activeCustomizerState.basePrice ||
        normalizeMenuCategory(product.category) !== activeCustomizerState.category) {
        showToast("This item changed. Reopen it from the menu for the current options.");
        return false;
    }
    const isPastry = activeCustomizerState.category === "pastries" || activeCustomizerState.type === "pastry";
    let addonsTotal = activeCustomizerState.addons.reduce((sum, a) => sum + a.price, 0);

    let unitPrice = activeCustomizerState.basePrice;
    let customsList = [];

    if (isPastry) {
        customsList.push(activeCustomizerState.serve);
    } else {
        unitPrice += activeCustomizerState.sizeExtra + activeCustomizerState.milkExtra + addonsTotal;
        customsList.push(activeCustomizerState.size);
        if (activeCustomizerState.milk !== "Whole Milk") customsList.push(activeCustomizerState.milk);
        if (activeCustomizerState.sugar) customsList.push(`${activeCustomizerState.sugar} sugar`);
        if (activeCustomizerState.ice !== "Regular Ice") customsList.push(activeCustomizerState.ice);
        activeCustomizerState.addons.forEach(a => customsList.push(a.name));
    }

    if (activeCustomizerState.note) {
        customsList.push(`"${activeCustomizerState.note}"`);
    }

    const customsSummary = customsList.join(" • ");

    const cartItem = {
        id: JSON.stringify([activeCustomizerState.productId, customsSummary]),
        productId: activeCustomizerState.productId,
        title: activeCustomizerState.title,
        basePrice: activeCustomizerState.basePrice,
        unitPrice: unitPrice,
        category: activeCustomizerState.category,
        type: activeCustomizerState.type,
        img: activeCustomizerState.img,
        desc: activeCustomizerState.desc,
        size: activeCustomizerState.size,
        sizeExtra: activeCustomizerState.sizeExtra,
        milk: activeCustomizerState.milk,
        milkExtra: activeCustomizerState.milkExtra,
        sugar: activeCustomizerState.sugar,
        ice: activeCustomizerState.ice,
        serve: activeCustomizerState.serve,
        addons: [...activeCustomizerState.addons],
        note: activeCustomizerState.note,
        customsSummary,
        qty: activeCustomizerState.qty
    };

    if (activeCustomizerState.mode === "buy") {
        checkoutItems = [cartItem];
        checkoutSource = 'direct';
        openCheckoutModal();
        return true;
    }
    if (activeCustomizerState.mode === "edit" && activeCustomizerState.cartIndex >= 0) {
        cartItems[activeCustomizerState.cartIndex] = cartItem;
        showToast(`Updated ${cartItem.title} in bag!`);
    } else {
        const existing = cartItems.find(i => i.id === cartItem.id);
        if (existing) {
            existing.qty += cartItem.qty;
        } else {
            cartItems.push(cartItem);
        }
        showToast(`Added ${cartItem.qty}× ${cartItem.title} to bag!`);
    }

    updateCartBadge();
    bounceCart();
    renderCartModal();
    return true;
}

/* ==========================================================================
   7. CHECKOUT & CART MODAL SYSTEM
   ========================================================================== */
function initDeliveryAddress() {
    const byId = id => document.getElementById(id);
    const fields = {
        full_name: ["deliveryName", "Enter the recipient’s full name."],
        mobile: ["deliveryMobile", "Enter a Philippine mobile number (09171234567 or +639171234567)."],
        street: ["deliveryStreet", "Enter your house/unit number and street."],
        barangay: ["deliveryBarangay", "Enter your barangay."],
        city: ["deliveryCity", "Enter your city."],
        landmark: ["deliveryLandmark"],
        rider_notes: ["deliveryRiderNotes"],
    };
    const editor = byId("deliveryAddressFields");
    const summary = byId("deliveryAddressSummary");
    let savedAddress = null;

    function setError(input, message) {
        const feedback = byId(`${input.id}Error`);
        feedback.hidden = !message;
        feedback.textContent = message;
        input.setAttribute("aria-invalid", String(Boolean(message)));
    }

    function save() {
        if (editor.hidden) return savedAddress;
        const address = {};
        let firstError;
        for (const [key, [id, message]] of Object.entries(fields)) {
            const input = byId(id);
            let value = input.value.trim();
            let invalid = !value && Boolean(message);
            if (key === "mobile") {
                value = value.replace(/[\s()-]/g, "");
                invalid = !/^(?:\+?63|0)9\d{9}$/.test(value);
                if (!invalid) value = `+63${value.slice(-10)}`;
            }
            if (message) setError(input, invalid ? message : "");
            if (invalid && !firstError) firstError = input;
            address[key] = value;
        }
        if (firstError) {
            firstError.focus();
            return null;
        }
        savedAddress = address;
        byId("deliveryAddressText").textContent = [address.full_name, address.mobile, address.street,
            `${address.barangay}, ${address.city}`, address.landmark && `Landmark: ${address.landmark}`,
            address.rider_notes && `Rider notes: ${address.rider_notes}`].filter(Boolean).join("\n");
        editor.hidden = true;
        summary.hidden = false;
        return savedAddress;
    }

    function sync() {
        const delivery = document.querySelector('input[name="fulfillment"]:checked')?.value === "delivery";
        byId("deliveryAddressCard").hidden = !delivery;
        ["pickupStyleOptions", "pickupNameField", "pickupPhoneField"].forEach(id => { byId(id).hidden = delivery; });
        byId("paymentTiming").textContent = delivery ? "Choose how you’d like to pay on delivery." : "Choose how you’d like to pay at pickup.";
        byId("cashTiming").textContent = delivery ? "Pay the rider on delivery" : "Pay at the food cart counter";
    }

    for (const [id, message] of Object.values(fields)) {
        if (message) byId(id).addEventListener("input", event => setError(event.target, ""));
    }
    byId("saveDeliveryAddress").addEventListener("click", () => {
        if (save()) byId("editDeliveryAddress").focus();
    });
    byId("editDeliveryAddress").addEventListener("click", () => {
        editor.hidden = false;
        summary.hidden = true;
        byId("deliveryName").focus();
    });
    sync();

    return { save, sync, reset() {
        savedAddress = null;
        for (const [id, message] of Object.values(fields)) {
            byId(id).value = "";
            if (message) setError(byId(id), "");
        }
        byId("deliveryAddressText").textContent = "";
        editor.hidden = false;
        summary.hidden = true;
    } };
}

function showOrderReceipt(receipt, customerName, digitalPaymentType) {
    const byId = id => document.getElementById(id);
    const delivery = receipt.fulfillment === "delivery";
    const amount = value => `₱${Number(value).toFixed(2)}`;
    const tracking = new URL("order-status.html", window.location.href);
    tracking.hash = `code=${receipt.tracking_token}`;
    byId("receiptTicketId").textContent = receipt.code;
    byId("receiptCustName").textContent = customerName;
    byId("receiptOrderType").textContent = delivery ? "Delivery" : "Pickup";
    const digitalChoice = digitalPaymentType === 'apple' ? 'Apple Pay' : 'Card';
    const paymentLabel = receipt.payment_method === 'Card / Apple Pay' ? digitalChoice : receipt.payment_method;
    byId("receiptPaymentMethod").textContent = `${paymentLabel} · payment due ${delivery ? "on delivery" : "at pickup"}`;
    byId("receiptTotalPaid").textContent = amount(receipt.total_amount);
    byId("trackOrderLiveBtn").href = tracking.href;
    const qrImage = byId('receiptTrackingQr');
    qrImage.hidden = true;
    try {
        const qr = window.qrcode(0, 'M');
        qr.addData(tracking.href);
        qr.make();
        qrImage.src = qr.createDataURL(4);
        qrImage.hidden = false;
    } catch {}
    byId("receiptItemsList").innerHTML = receipt.items.map(item => `
        <div class="receipt-item-row">
            <span><strong>${Number(item.quantity)}×</strong> ${escapeHtml(item.product_name)}</span>
            <span>${amount(item.subtotal)}</span>
        </div>`).join("");

    byId("checkoutFormView").style.display = "none";
    byId("receiptView").classList.add("active");
    byId("checkoutModal").classList.add("open");
    byId("checkoutBackdrop").classList.add("open");
    byId("checkoutModal").setAttribute("aria-labelledby", "receiptHeading");
    byId("receiptHeading").focus();
}

function initCheckoutAndCartSystem() {
    const cartTrigger = document.getElementById("cartTrigger");
    const bagPanel = document.getElementById('bagPanel');
    const bagBackdrop = document.getElementById('bagBackdrop');
    const favoritesPanel = document.getElementById('favoritesPanel');
    const favoritesBackdrop = document.getElementById('favoritesBackdrop');
    const closeBag = () => { bagPanel?.classList.remove('open'); bagBackdrop?.classList.remove('open'); };
    const closeFavorites = () => { favoritesPanel?.classList.remove('open'); favoritesBackdrop?.classList.remove('open'); };
    document.getElementById('bagCloseBtn')?.addEventListener('click', closeBag);
    document.getElementById('bagContinueBtn')?.addEventListener('click', closeBag);
    bagBackdrop?.addEventListener('click', closeBag);
    document.getElementById('favoritesTrigger')?.addEventListener('click', () => { renderBagFavorites(); favoritesPanel?.classList.add('open'); favoritesBackdrop?.classList.add('open'); });
    document.getElementById('favoritesCloseBtn')?.addEventListener('click', closeFavorites);
    favoritesBackdrop?.addEventListener('click', closeFavorites);
    document.getElementById('bagCheckoutBtn')?.addEventListener('click', () => {
        if (!cartItems.length || menuState !== 'ready') return;
        checkoutSource = 'bag';
        checkoutItems = cartItems.map(item => ({...item}));
        closeBag();
        openCheckoutModal();
    });
    const checkoutModal = document.getElementById("checkoutModal");
    if (!checkoutModal) return;
    const checkoutBackdrop = document.getElementById("checkoutBackdrop");
    const modalCloseBtn = document.getElementById("modalCloseBtn");
    const clearCartBtn = document.getElementById("clearCartBtn");
    const confirmPayBtn = document.getElementById("confirmPayBtn");
    const checkoutError = document.getElementById('checkoutError');
    const setCheckoutError = message => {
        checkoutError.textContent = message;
        checkoutError.hidden = !message;
        if (message) checkoutError.focus();
    };
    const newOrderBtn = document.getElementById("newOrderBtn");
    const deliveryAddress = initDeliveryAddress();
    updateCartBadge();
    const phoneInput = document.getElementById('custPhone');
    const phoneError = document.getElementById('phoneError');
    const emailInput = document.getElementById('custEmail');
    const emailError = document.getElementById('emailError');
    const passcodeInput = document.getElementById('receiptPasscode');
    const passcodeError = document.getElementById('passcodeError');
    const setPasscodeError = message => {
        passcodeError.textContent = message;
        passcodeError.hidden = !message;
        passcodeInput.setAttribute('aria-invalid', String(Boolean(message)));
        if (message) passcodeInput.focus();
    };
    passcodeInput.addEventListener('input', () => setPasscodeError(''));
    const demoCardForm = document.getElementById('demoCardFields');
    const demoCardStatus = document.getElementById('demoCardStatus');
    const resetPaymentDemo = () => {
        demoCardForm.reset();
        demoCardStatus.textContent = '';
        document.getElementById('demoWalletCard').selectedIndex = 0;
    };
    demoCardForm.addEventListener('submit', event => {
        event.preventDefault();
        demoCardStatus.textContent = 'Sample details match. No payment was taken.';
    });
    demoCardForm.addEventListener('input', () => { demoCardStatus.textContent = ''; });
    const syncPaymentInstructions = () => {
        const method = document.querySelector('input[name="paymentMethod"]:checked')?.value || 'GCash / Maya';
        const delivery = document.querySelector('input[name="fulfillment"]:checked')?.value === 'delivery';
        const timing = delivery ? 'on delivery' : 'at pickup';
        const digitalChoice = document.getElementById('digitalPaymentChoice');
        const choice = document.querySelector('input[name="digitalPaymentType"]:checked')?.value === 'apple' ? 'Apple Pay' : 'card';
        document.getElementById('showGcashQrBtn').hidden = method !== 'GCash / Maya';
        const digital = method === 'Card / Apple Pay';
        digitalChoice.hidden = !digital;
        demoCardForm.hidden = !digital || choice !== 'card';
        document.getElementById('applePayDemo').hidden = !digital || choice !== 'Apple Pay';
        document.getElementById('paymentInstructionText').textContent = method === 'Cash'
            ? `Pay cash ${timing}. No payment is taken online.`
            : digital
                ? `Pay by ${choice} ${timing}. No payment is taken online.`
                : `Pay with GCash or Maya ${timing}. Placing an order does not confirm payment.`;
        document.getElementById('cardTiming').textContent = `Pay ${timing}`;
    };
    syncPaymentInstructions();

    function validateEmail() {
        if (!emailInput) return true;
        const value = emailInput.value.trim();
        const valid = !value || (value.length <= 254 && /^[a-zA-Z0-9_%+\-]+(?:\.[a-zA-Z0-9_%+\-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(value));
        const message = valid ? '' : 'Please enter a valid email address with a domain extension (e.g., name@example.com).';
        emailInput.setCustomValidity(message);
        emailInput.setAttribute('aria-invalid', String(!valid));
        if (emailError) {
            emailError.textContent = message;
            emailError.hidden = valid;
        }
        return valid;
    }

    if (emailInput) {
        emailInput.addEventListener('input', validateEmail);
        emailInput.addEventListener('blur', () => {
            emailInput.value = emailInput.value.trim();
            validateEmail();
        });
    }

    function showPhoneReminder(message) {
        if (!phoneError) return;
        phoneError.textContent = message;
        phoneError.hidden = !message;
    }

    if (phoneInput) {
        // Check the proposed value before maxlength silently blocks extra digits.
        phoneInput.addEventListener('beforeinput', event => {
            if (!event.inputType.startsWith('insert') || event.data == null) return;
            const proposed = phoneInput.value.slice(0, phoneInput.selectionStart)
                + event.data + phoneInput.value.slice(phoneInput.selectionEnd);
            if (/[^0-9]/.test(event.data) || proposed.length > 12) {
                event.preventDefault();
                showPhoneReminder(proposed.replace(/[^0-9]/g, '').length > 12
                    ? 'Phone number can contain a maximum of 12 digits.'
                    : 'Please enter digits only (0-9).');
            }
        });
        phoneInput.addEventListener('paste', event => {
            const pasted = event.clipboardData?.getData('text');
            if (pasted == null) return;
            event.preventDefault();
            const start = phoneInput.selectionStart ?? phoneInput.value.length;
            const end = phoneInput.selectionEnd ?? start;
            const proposed = phoneInput.value.slice(0, start) + pasted + phoneInput.value.slice(end);
            const digits = proposed.replace(/[^0-9]/g, '');
            phoneInput.value = digits.slice(0, 12);
            showPhoneReminder(digits.length > 12
                ? 'Phone number can contain a maximum of 12 digits. Extra digits were removed.'
                : /[^0-9]/.test(proposed) ? 'Please enter digits only (0-9). Other characters were removed.' : '');
        });
        // Covers autofill and input methods that do not support beforeinput.
        phoneInput.addEventListener('input', () => {
            const original = phoneInput.value;
            const digits = original.replace(/[^0-9]/g, '');
            phoneInput.value = digits.slice(0, 12);
            showPhoneReminder(digits.length > 12
                ? 'Phone number can contain a maximum of 12 digits. Extra digits were removed.'
                : original !== digits ? 'Please enter digits only (0-9).' : '');
        });
    }

    // 1. "+ Add to Cart" buttons on cards
    document.querySelector(".products-grid")?.addEventListener("click", event => {
        const button = event.target.closest(".cart.add-btn, .buy-now-btn");
        if (button && !button.disabled) {
            const card = button.closest(".cart-card");
            if (button.matches(".buy-now-btn")) {
                openCustomizerForCard(card, "buy");
                return;
            }
            const item = extractQuickCardData(card);
            if (!addItemToCart(item)) return;
            bounceCart();
            button.classList.add('just-added');
            const originalLabel = button.dataset.restingLabel || button.innerHTML;
            button.dataset.restingLabel = originalLabel;
            button.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> <span>Added</span>';
            clearTimeout(button.addedTimer);
            button.addedTimer = setTimeout(() => {
                if (!button.disabled) button.innerHTML = originalLabel;
                button.classList.remove('just-added');
            }, 1400);
            showToast(`Added ${item.qty}× ${item.title} to bag!`);
        }
    });

    // 3. Floating Cart Trigger
    if (cartTrigger) {
        cartTrigger.addEventListener("click", () => {
            openBag();
        });
    }

    // 4. Close Modal
    const gcashQrDialog = document.getElementById("gcashQrDialog");
    const showGcashQr = () => {
        if (gcashQrDialog && !gcashQrDialog.open) gcashQrDialog.showModal();
    };
    const closeGcashQr = () => {
        if (gcashQrDialog?.open) gcashQrDialog.close();
    };
    document.getElementById("gcashQrClose")?.addEventListener("click", closeGcashQr);
    document.getElementById("gcashQrDone")?.addEventListener("click", closeGcashQr);
    gcashQrDialog?.addEventListener("click", event => {
        if (event.target !== gcashQrDialog) return;
        const bounds = gcashQrDialog.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) closeGcashQr();
    });
    // Let Escape dismiss the QR dialog without closing checkout underneath it.
    gcashQrDialog?.addEventListener("keydown", event => {
        if (event.key === "Escape") event.stopPropagation();
    });
    function closeCheckout() {
        if (confirmPayBtn?.classList.contains("is-brewing")) return;
        closeGcashQr();
        resetPaymentDemo();
        if (checkoutModal) checkoutModal.classList.remove("open");
        if (checkoutBackdrop) checkoutBackdrop.classList.remove("open");
        checkoutItems = null;
    }

    if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeCheckout);
    document.getElementById('continueShoppingBtn')?.addEventListener('click', () => {
        if (confirmPayBtn?.classList.contains('is-brewing')) return;
        const backToBag = checkoutSource === 'bag';
        closeCheckout();
        if (backToBag) openBag();
    });
    if (checkoutBackdrop) checkoutBackdrop.addEventListener("click", closeCheckout);
    document.querySelectorAll('input[name="fulfillment"], input[name="pickupStyle"], input[name="paymentMethod"], input[name="digitalPaymentType"]').forEach(input => {
        input.addEventListener('change', () => {
            document.querySelectorAll(`input[name="${input.name}"]`).forEach(radio => {
                radio.closest('label').classList.toggle('active', radio.checked);
            });
            if (input.name === "fulfillment") deliveryAddress.sync();
            if (input.name === "paymentMethod" || input.name === "digitalPaymentType") resetPaymentDemo();
            if (input.name !== "pickupStyle") syncPaymentInstructions();
        });
    });
    document.getElementById('custName')?.addEventListener('input', event => {
        event.target.removeAttribute('aria-invalid');
        document.getElementById('nameError').hidden = true;
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && checkoutModal && checkoutModal.classList.contains("open")) {
            closeCheckout();
        }
    });

    // 5. Clear Cart
    if (clearCartBtn) {
        clearCartBtn.addEventListener("click", () => {
            cartItems = [];
            updateCartBadge();
            renderCartModal();
            showToast("Food cart cleared");
        });
    }

    // QR instructions are available on request; selecting GCash does not imply payment.
    document.getElementById('showGcashQrBtn')?.addEventListener('click', showGcashQr);

    confirmPayBtn?.addEventListener("click", async () => {
        if (confirmPayBtn.classList.contains("is-brewing")) return;
        setCheckoutError('');
        if (!checkoutItems?.length) {
            showToast("Your cart is empty! Please choose a beverage or pastry.");
            return;
        }

        const orderItems = checkoutItems.map(item => ({ ...item }));
        const fulfillment = document.querySelector('input[name="fulfillment"]:checked')?.value || "pickup";
        const delivery = fulfillment === "delivery";
        const custNameInput = document.getElementById("custName");
        const address = delivery ? deliveryAddress.save() : null;
        const customerName = address?.full_name || custNameInput.value.trim();
        const phone = delivery ? "" : phoneInput.value.trim();
        if (delivery && !address) return;
        if (!customerName) {
            document.getElementById("nameError").hidden = false;
            custNameInput.setAttribute("aria-invalid", "true");
            custNameInput.setAttribute("aria-describedby", "nameError");
            custNameInput.focus();
            return;
        }
        if (!validateEmail()) {
            emailInput.focus();
            return;
        }
        if (!/^\d{0,12}$/.test(phone)) {
            showPhoneReminder("Please enter digits only, up to a maximum of 12.");
            phoneInput.focus();
            return;
        }

        const passcode = passcodeInput.value.trim().normalize('NFC');
        if (passcode.length > 8 || !/^[\p{L}\p{M}\p{N} _-]+$/u.test(passcode)) {
            setPasscodeError('Choose 1–8 characters: letters, numbers, spaces, hyphens or underscores.');
            return;
        }
        const digitalPaymentType = document.querySelector('input[name="digitalPaymentType"]:checked')?.value;
        const payload = {
            fulfillment, passcode,
            customer_name: customerName,
            customer_email: emailInput.value.trim() || null,
            notes: document.getElementById("baristaNote").value.trim(),
            payment_method: document.querySelector('input[name="paymentMethod"]:checked')?.value || "GCash / Maya",
            ...(delivery ? { delivery_address: address } : {
                contact_phone: phone || null,
                pickup_style: document.querySelector('input[name="pickupStyle"]:checked')?.value,
            }),
            items: orderItems.map(item => ({
                product_id: item.productId, quantity: item.qty, base_price: item.basePrice,
                size: item.size, milk: item.milk, sugar: item.sugar, ice: item.ice,
                serve: item.serve, addons: (item.addons || []).map(addon => addon.name), note: item.note,
            })),
        };
        confirmPayBtn.classList.add("is-brewing");
        confirmPayBtn.disabled = true;
        confirmPayBtn.setAttribute('aria-busy', 'true');
        const loaderText = confirmPayBtn.querySelector(".loader-text");
        const barFill = confirmPayBtn.querySelector(".loader-bar-fill");
        if (loaderText) loaderText.textContent = "Sending your order...";
        if (barFill) barFill.style.width = "40%";

        try {
            const products = await refreshMenu?.();
            if (!products) {
                setCheckoutError("Could not verify menu availability. Please try again.");
                return;
            }
            const unavailable = orderItems.some(item => products.get(item.productId)?.is_available !== true);
            const changed = !unavailable && orderItems.some(item => {
                const product = products.get(item.productId);
                return item.basePrice !== Number(product.price) || item.title !== product.name ||
                    item.category !== normalizeMenuCategory(product.category);
            });
            if (unavailable || changed) {
                renderCartModal();
                const nextStep = checkoutSource === 'bag' ? 'Return to the bag and update it.' : 'Return to the menu and choose the item again.';
                setCheckoutError(`${unavailable ? 'An item is unavailable.' : 'A menu item changed.'} ${nextStep}`);
                return;
            }
            const result = await window.kopiClient.createOrder(payload);
            const receipt = result?.data;
            if (result?.code === 'PASSCODE_TAKEN') {
                setPasscodeError(result.error);
                return;
            }
            if (!result?.success || receipt?.code !== passcode || !/^[A-Za-z0-9_-]{32}$/.test(receipt?.tracking_token || "") || !Array.isArray(receipt.items)) {
                setCheckoutError(result?.error || "We could not send your order. Your selections are safe; please try again.");
                return;
            }
            showOrderReceipt(receipt, customerName, digitalPaymentType);
            passcodeInput.value = '';
            setPasscodeError('');
            resetPaymentDemo();
            if (checkoutSource === 'bag') {
                cartItems = [];
                updateCartBadge();
                renderCartModal();
            }
            deliveryAddress.reset();
            window.kopiClient.playChime?.("ping");
        } catch {
            setCheckoutError("We could not send your order. Your selections are safe; please try again.");
        } finally {
            confirmPayBtn.classList.remove("is-brewing");
            confirmPayBtn.disabled = false;
            confirmPayBtn.removeAttribute('aria-busy');
            if (barFill) barFill.style.width = "0%";
        }
    });

    newOrderBtn?.addEventListener("click", () => {
        document.getElementById("receiptView").classList.remove("active");
        closeCheckout();
    });

    document.getElementById("copyOrderCodeBtn")?.addEventListener("click", async () => {
        const code = document.getElementById("receiptTicketId");
        if (!code.textContent) return;
        try {
            await navigator.clipboard.writeText(code.textContent);
            showToast("Receipt passcode copied.");
        } catch {
            const range = document.createRange();
            range.selectNodeContents(code);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
            showToast("Couldn’t copy automatically. Copy the highlighted code.");
        }
    });

    document.getElementById("printReceiptBtn")?.addEventListener("click", () => window.print());
}

function extractQuickCardData(card) {
    const title = card.getAttribute("data-title") || card.querySelector("h2")?.textContent || "Specialty Drink";
    const productId = card.dataset.productId;
    const basePrice = Number(card.dataset.basePrice);
    const category = card.getAttribute("data-category") || "signature";
    const type = card.getAttribute("data-type") || (category === "pastries" ? "pastry" : "coffee");
    const img = card.querySelector("img")?.src || "";
    const desc = card.querySelector(".desc")?.textContent || "";

    const activeSize = card.querySelector(".size-chips .chip.active");
    const sizeVal = activeSize ? (activeSize.getAttribute("data-size") || activeSize.textContent.split(" ")[0]) : "Regular";
    const sizeExtra = activeSize ? parseInt(activeSize.getAttribute("data-extra") || "0", 10) : 0;

    const isPastry = category === "pastries" || type === "pastry";
    const activeSugar = card.querySelector(".sugar-chips .chip.active");
    const sugarVal = activeSugar
        ? (activeSugar.getAttribute("data-sugar") || activeSugar.textContent)
        : (isPastry ? "Warm Toasted" : "50%");

    let unitPrice = basePrice;
    let customsList = [];

    if (isPastry) {
        customsList.push(sugarVal);
    } else {
        unitPrice += sizeExtra;
        customsList.push(sizeVal);
        if (sugarVal) customsList.push(`${sugarVal} sugar`);
    }

    const customsSummary = customsList.join(" • ");
    const qty = parseInt(card.querySelector(".quantity span")?.textContent || "1", 10);

    return {
        id: JSON.stringify([productId, customsSummary]),
        productId,
        title,
        basePrice,
        unitPrice,
        category,
        type,
        img,
        desc,
        size: sizeVal,
        sizeExtra,
        milk: "Whole Milk",
        milkExtra: 0,
        sugar: sugarVal,
        ice: "Regular Ice",
        serve: sugarVal,
        addons: [],
        note: "",
        customsSummary,
        qty
    };
}

function addItemToCart(newItem) {
    if (!canOrderProduct(menuProducts?.get(newItem.productId))) return false;
    const existing = cartItems.find(i => i.id === newItem.id);
    if (existing) {
        Object.assign(existing, newItem, { qty: existing.qty + newItem.qty });
    } else {
        cartItems.push({ ...newItem });
    }
    updateCartBadge();
    renderCartModal();
    return true;
}

function updateCartBadge() {
    try { localStorage.setItem(cartStorageKey, JSON.stringify(cartItems)); } catch {}
    const cartCountEl = document.getElementById("cartCount");
    const totalCount = cartItems.reduce((sum, item) => sum + item.qty, 0);
    const totalAmount = calculateCartTotal();
    if (cartCountEl) cartCountEl.textContent = totalCount;
    const total = document.querySelector('#cartTrigger .bag-total');
    if (total) total.textContent = `\u20b1${totalAmount.toLocaleString('en-PH')}`;
    const trigger = document.getElementById('cartTrigger');
    trigger?.classList.toggle('has-items', totalCount > 0);
    trigger?.setAttribute('aria-label', `Review bag, ${totalCount} ${totalCount === 1 ? 'item' : 'items'}, ${totalAmount} pesos`);
}

function calculateCartTotal() {
    return cartItems.reduce((sum, item) => sum + (item.unitPrice * item.qty), 0);
}

function openBag() {
    renderCartModal();
    document.getElementById('bagPanel')?.classList.add('open');
    document.getElementById('bagBackdrop')?.classList.add('open');
}

function openCheckoutModal() {
    const checkoutModal = document.getElementById("checkoutModal");
    const checkoutBackdrop = document.getElementById("checkoutBackdrop");
    const formView = document.getElementById("checkoutFormView");
    const receiptView = document.getElementById("receiptView");

    if (!checkoutItems?.length && receiptView?.classList.contains("active")) {
        checkoutModal?.classList.add("open");
        checkoutBackdrop?.classList.add("open");
        document.getElementById("receiptHeading")?.focus();
        return;
    }
    if (receiptView) receiptView.classList.remove("active");
    if (formView) formView.style.display = "flex";
    checkoutModal?.setAttribute("aria-labelledby", "modalTitle");

    renderCheckoutSummary();
    const backButton = document.getElementById('continueShoppingBtn');
    if (backButton) backButton.textContent = checkoutSource === 'bag' ? 'Back to bag' : 'Back to menu';
    const title = document.getElementById('modalTitle');
    if (title) title.textContent = checkoutSource === 'bag' ? 'Checkout your bag' : 'Buy Now checkout';
    const error = document.getElementById('checkoutError');
    if (error) { error.hidden = true; error.textContent = ''; }
    if (checkoutModal) checkoutModal.classList.add("open");
    if (checkoutBackdrop) checkoutBackdrop.classList.add("open");
    title?.focus();
}

function renderCheckoutSummary() {
    const items = checkoutItems || [];
    const total = items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
    const amount = `₱${total.toLocaleString('en-PH')}`;
    document.getElementById('checkoutItemsList').innerHTML = items.map(item => `<div class="checkout-summary-item"><img src="${escapeHtml(item.img)}" alt=""><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.customsSummary)}</span><small>Qty ${item.qty}</small></div><b>₱${(item.unitPrice * item.qty).toLocaleString('en-PH')}</b></div>`).join('');
    for (const id of ['summarySubtotal', 'summaryTotal', 'payBtnAmount']) {
        const target = document.getElementById(id);
        if (target) target.textContent = amount;
    }
}

function renderCartModal() {
    const itemsListEl = document.getElementById("cartItemsList");
    const modalItemCount = document.getElementById("modalItemCount");
    const subtotalEl = document.getElementById("summarySubtotal");
    const totalEl = document.getElementById("summaryTotal");
    const payBtnAmount = document.getElementById("payBtnAmount");
    const optionsSection = document.getElementById("checkoutOptionsSection");
    const custSection = document.getElementById("customerInfoSection");
    const paySection = document.getElementById("paymentMethodSection");
    const priceSection = document.getElementById("priceSummarySection");
    const confirmBtn = document.getElementById("confirmPayBtn");

    const totalCount = cartItems.reduce((sum, item) => sum + item.qty, 0);
    const totalAmount = calculateCartTotal();

    if (modalItemCount) modalItemCount.textContent = totalCount;
    const bagSubtotal = document.getElementById('bagSubtotal');
    if (bagSubtotal) bagSubtotal.textContent = `₱${totalAmount.toLocaleString('en-PH')}`;
    document.getElementById('bagCheckoutBtn').disabled = cartItems.length === 0 || menuState !== 'ready';
    document.getElementById('bagCheckoutBtn').textContent = `Proceed to Checkout · ₱${totalAmount.toLocaleString('en-PH')}`;

    if (!itemsListEl) return;
    renderBagFavorites();

    if (cartItems.length === 0) {
        itemsListEl.innerHTML = `
            <div class="empty-cart-state" id="emptyCartState">
                <div class="empty-cart-icon"><i class="fa-solid fa-mug-saucer"></i></div>
                <p class="empty-title">Your food cart is empty</p>
                <p class="empty-sub">Choose any delicious brew or fresh pastry to get started.</p>
            </div>
        `;
        return;
    }


    itemsListEl.innerHTML = cartItems.map((item, index) => `
        <div class="cart-item-row" data-index="${index}">
            <div class="item-thumb-col">
                <img src="${escapeHtml(item.img)}" alt="${escapeHtml(item.title)}">
                <div class="item-details">
                    <span class="item-name">${escapeHtml(item.title)}${menuProducts?.get(item.productId)?.is_available === true ? '' : ' (Unavailable)'}</span>
                    <span class="item-customs">${escapeHtml(item.customsSummary)}</span>
                    <button class="item-edit-btn" data-index="${index}" title="Edit Customizations">
                        <i class="fa-solid fa-sliders"></i> Edit
                    </button>
                </div>
            </div>
            <div class="item-controls-col">
                <div class="item-qty-pill">
                    <button aria-label="Decrease quantity" class="cart-minus-btn" data-index="${index}"><i class="fa-solid fa-minus"></i></button>
                    <span>${item.qty}</span>
                    <button aria-label="Increase quantity" class="cart-plus-btn" data-index="${index}"><i class="fa-solid fa-plus"></i></button>
                </div>
                <span class="item-price-col">₱${item.unitPrice * item.qty}</span>
                <button class="item-remove-btn" data-index="${index}" title="Remove item"><i class="fa-solid fa-trash-can"></i></button>
            </div>
        </div>
    `).join("");

    // Wire "Edit Customization" button inside cart row
    itemsListEl.querySelectorAll(".item-edit-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = parseInt(btn.getAttribute("data-index") || "0", 10);
            openCustomizerForCartItem(idx);
        });
    });

    // Wire item quantity buttons inside modal
    itemsListEl.querySelectorAll(".cart-plus-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = parseInt(btn.getAttribute("data-index") || "0", 10);
            if (cartItems[idx]) {
                cartItems[idx].qty++;
                updateCartBadge();
                renderCartModal();
            }
        });
    });

    itemsListEl.querySelectorAll(".cart-minus-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = parseInt(btn.getAttribute("data-index") || "0", 10);
            if (cartItems[idx]) {
                if (cartItems[idx].qty > 1) {
                    cartItems[idx].qty--;
                } else {
                    cartItems.splice(idx, 1);
                }
                updateCartBadge();
                renderCartModal();
            }
        });
    });

    itemsListEl.querySelectorAll(".item-remove-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = parseInt(btn.getAttribute("data-index") || "0", 10);
            const removed = cartItems.splice(idx, 1);
            if (removed.length > 0) {
                showToast(`Removed ${removed[0].title}`);
            }
            updateCartBadge();
            renderCartModal();
        });
    });
}

let cartBumpTimer;
function bounceCart() {
    const trigger = document.getElementById("cartTrigger");
    if (!trigger) return;
    trigger.classList.remove("is-bumping");
    void trigger.offsetWidth;
    trigger.classList.add("is-bumping");
    clearTimeout(cartBumpTimer);
    cartBumpTimer = setTimeout(() => {
        trigger.classList.remove("is-bumping");
    }, 480);
}

let toastTimeout;
function showToast(message) {
    let toast = document.querySelector(".toast");
    if (!toast) {
        toast = document.createElement("div");
        toast.className = "toast";
        document.body.appendChild(toast);
    }
    toast.setAttribute("role", "status");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
        toast.classList.remove("show");
    }, 2400);
}

/* ==========================================================================
   8. FAVORITE HEARTS
   ========================================================================== */
function initHeartFavorites(card) {
    const heart = card.querySelector(".heart");
    const id = card.dataset.productId;
    const setState = active => {
        heart.classList.toggle("active", active);
        heart.setAttribute("aria-pressed", String(active));
        heart.setAttribute("aria-label", active ? "Remove from favorites" : "Save to favorites");
        heart.querySelector("i").classList.toggle("fa-solid", active);
        heart.querySelector("i").classList.toggle("fa-regular", !active);
    };
    setState(favoriteIds.has(id));
    heart.addEventListener("click", event => {
        event.stopPropagation();
        const active = !favoriteIds.has(id);
        if (active) favoriteIds.add(id); else favoriteIds.delete(id);
        try { localStorage.setItem(favoriteStorageKey, JSON.stringify([...favoriteIds])); } catch {}
        setState(active);
        renderBagFavorites();
        showToast(active ? "Saved to favorites!" : "Removed from favorites");
    });
}

function renderBagFavorites() {
    const list = document.getElementById('favoriteItemsList');
    const count = document.getElementById('favoriteCount');
    if (!list) return;
    const saved = [...favoriteIds].map(id => [id, menuProducts?.get(id)]).filter(([, product]) => product);
    if (count) count.textContent = String(saved.length);
    const bagCount = document.getElementById('bagFavoriteCount');
    if (bagCount) {
        bagCount.textContent = `${saved.length} ♥`;
        bagCount.hidden = saved.length === 0;
    }
    list.innerHTML = saved.length ? saved.map(([id, product]) => `
        <div class="favorite-item-row">
            <img src="${escapeHtml(menuImageUrl(product.image))}" alt="" loading="lazy">
            <div><strong>${escapeHtml(product.name)}</strong><span>₱${Number(product.price)}</span></div>
            <button type="button" class="favorite-add-btn" data-id="${escapeHtml(id)}" ${canOrderProduct(product) ? '' : 'disabled'}>${menuState !== 'ready' ? 'Preview only' : product.is_available ? 'Add to bag' : 'Sold out'}</button>
            <button type="button" class="favorite-remove-btn" data-id="${escapeHtml(id)}" aria-label="Remove ${escapeHtml(product.name)} from favorites"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>`).join('') : '<p class="favorite-empty">Tap a heart on the menu to save a favorite here.</p>';
    list.querySelectorAll('.favorite-add-btn').forEach(button => button.addEventListener('click', () => {
        const card = [...document.querySelectorAll('.products-grid .cart-card')].find(item => item.dataset.productId === button.dataset.id);
        if (card && addItemToCart(extractQuickCardData(card))) showToast('Added favorite to bag!');
    }));
    list.querySelectorAll('.favorite-remove-btn').forEach(button => button.addEventListener('click', () => {
        favoriteIds.delete(button.dataset.id);
        try { localStorage.setItem(favoriteStorageKey, JSON.stringify([...favoriteIds])); } catch {}
        const card = [...document.querySelectorAll('.products-grid .cart-card')].find(item => item.dataset.productId === button.dataset.id);
        const heart = card?.querySelector('.heart');
        if (heart) {
            heart.classList.remove('active');
            heart.setAttribute('aria-pressed', 'false');
            heart.setAttribute('aria-label', 'Save to favorites');
            heart.querySelector('i').classList.replace('fa-solid', 'fa-regular');
        }
        renderBagFavorites();
    }));
}

/* ==========================================================================
   9. SUPABASE GOOGLE AUTHENTICATION INTEGRATION
   ========================================================================== */
function initGoogleAuthIntegration() {
    const client = window.kopiClient;
    const quickBtn = document.getElementById("googleQuickSignInBtn");
    const container = document.getElementById("googleAuthContainer");
    const custNameInput = document.getElementById("custName");
    const custEmailInput = document.getElementById("custEmail");

    function renderUserStatus(user) {
        if (!container) return;
        if (user) {
            if (custNameInput && !custNameInput.value) custNameInput.value = user.name;
            if (custEmailInput && !custEmailInput.value) custEmailInput.value = user.email;

            container.innerHTML = `
                <div class="d-flex align-items-center justify-content-between">
                    <div class="d-flex align-items-center gap-2">
                        <img src="${user.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=80&h=80&fit=crop'}" 
                             alt="Avatar" class="rounded-circle" style="width: 28px; height: 28px; object-fit: cover; border: 1.5px solid #BB8C64;">
                        <div>
                            <div class="text-white small fw-bold" style="font-size: 0.82rem;">${escapeHtml(user.name)}</div>
                            <div class="text-secondary small" style="font-size: 0.72rem;"><i class="fa-brands fa-google text-warning me-1"></i> ${escapeHtml(user.email)}</div>
                        </div>
                    </div>
                    <button type="button" class="btn btn-sm btn-outline-secondary rounded-pill py-0 px-2 text-white-50" id="googleSignOutBtn" style="font-size: 0.72rem;">
                        Sign Out
                    </button>
                </div>
            `;
            const signOutBtn = document.getElementById("googleSignOutBtn");
            if (signOutBtn) {
                signOutBtn.addEventListener("click", () => {
                    if (client) client.logout();
                    renderUserStatus(null);
                    showToast("Signed out of Google account");
                });
            }
        } else {
            container.innerHTML = `
                <div class="d-flex align-items-center justify-content-between">
                    <span class="small text-secondary"><i class="fa-brands fa-google text-warning me-1"></i> Faster ordering with Google:</span>
                    <button type="button" class="btn btn-sm btn-outline-warning rounded-pill py-0 px-2" id="googleQuickSignInBtn" style="font-size: 0.75rem;">
                        <i class="fa-brands fa-google me-1"></i> Continue with Google
                    </button>
                </div>
            `;
            const newQuickBtn = document.getElementById("googleQuickSignInBtn");
            if (newQuickBtn) {
                newQuickBtn.addEventListener("click", handleGoogleSignIn);
            }
        }
    }

    async function handleGoogleSignIn() {
        if (!client) return;
        try {
            await client.signInWithGoogle();
        } catch (err) {
            showToast("Google sign in: " + (err.message || err));
        }
    }

    if (quickBtn) {
        quickBtn.addEventListener("click", handleGoogleSignIn);
    }

    if (client) {
        client.on("auth:change", (user) => {
            renderUserStatus(user);
        });
        client.on("auth:changed", (user) => {
            renderUserStatus(user);
        });
        renderUserStatus(client.getCurrentUser());
    }
}

function escapeHtml(str) {
    if (!str) return "";
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* ==========================================================================
   10. LIVE DATABASE MENU SYNC (Products CRUD & Availability)
   ========================================================================== */
function normalizeMenuCategory(category) {
    const key = String(category ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
    return key === 'coffee' ? 'signature' : key;
}

function menuImageUrl(value) {
    if (value) {
        try {
            const url = new URL(value, document.baseURI);
            if (['https:', 'http:'].includes(url.protocol)) return url.href;
        } catch {}
    }
    return 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=800&q=80';
}

const koreanMenuNames = new Map([
    ['iced latte', '아이스 라떼'],
    ['spanish latte', '스패니시 라떼'],
    ['matcha latte', '말차 라떼'],
    ['caramel macchiato', '카라멜 마키아토'],
    ['caramel iced coffee', '카라멜 아이스 커피'],
    ['hazelnut latte', '헤이즐넛 라떼'],
    ['iced americano', '아이스 아메리카노'],
    ['strawberry cream latte', '딸기 크림 라떼'],
    ['artisan butter croissant', '수제 버터 크루아상'],
    ['spiced apple turnover', '시나몬 애플 턴오버'],
    ['pain au chocolat', '뺑 오 쇼콜라'],
    ['peach hibiscus tea', '복숭아 히비스커스 티']
]);

function updateMenuCard(card, id, product) {
    const category = normalizeMenuCategory(product.category);
    const pastry = category === 'pastries';
    Object.assign(card.dataset, {
        productId: id, category, type: pastry ? 'pastry' : category === 'non-coffee' ? 'tea' : 'coffee',
        title: product.name ?? '', basePrice: Number(product.price)
    });
    card.querySelector('h2').textContent = card.dataset.title;
    const koreanName = String(product.korean_name ?? '').trim() ||
        koreanMenuNames.get(card.dataset.title.trim().toLowerCase()) || '';
    const subtitle = card.querySelector('.product-name-ko');
    subtitle.textContent = koreanName;
    subtitle.hidden = !koreanName;
    card.querySelector('.desc').textContent = product.description ?? '';
    const img = card.querySelector('img');
    const url = menuImageUrl(product.image);
    if (img.src !== url) img.src = url;
    img.alt = card.dataset.title;
    card.querySelector('.price-tag').textContent = `₱${Number(product.price)}`;
    const available = canOrderProduct(product);
    const soldOut = product.is_available === false;
    card.classList.toggle('is-sold-out', soldOut);
    const add = card.querySelector('.add-btn');
    const label = '<i class="fa-solid fa-plus" aria-hidden="true"></i> <span>Add</span>';
    add.dataset.restingLabel = label;
    if (add.disabled !== !available || !add.classList.contains('just-added')) {
        add.classList.remove('just-added');
        clearTimeout(add.addedTimer);
        if (available) add.innerHTML = label;
        else add.textContent = soldOut ? 'Sold Out' : 'Preview only';
    }
    card.style.opacity = soldOut ? '0.68' : '';
    const badge = card.querySelector('.tag-badge');
    badge.hidden = !soldOut;
    badge.textContent = soldOut ? 'Sold Out' : '';
    card.querySelectorAll('.cart-actions button').forEach(button => {
        button.disabled = !available;
    });
}

function initLiveMenuSync(applyMenuFilters) {
    const client = window.kopiClient;
    const grid = document.querySelector('.products-grid');
    const template = document.getElementById('menuCardTemplate');
    if (!grid || !template) return;
    const errorMessage = document.getElementById('menuError');
    const cards = new Map();
    let seenLiveCatalog = false;
    let pending = false;
    let inFlight;

    function sync() {
        pending = true;
        if (inFlight) return inFlight;
        inFlight = (async () => {
            do {
                pending = false;
                let result;
                try { result = await client?.getProducts(); } catch {}
                const received = result?.success && Array.isArray(result.data);
                const current = received && ['live', 'browse'].includes(result.source);
                const rows = received && (current || !seenLiveCatalog) ? result.data : null;
                if (current) seenLiveCatalog = true;
                const catalog = rows ?? (menuProducts ? null : window.KKEOPI_MENU_CATALOG);
                if (catalog) menuProducts = new Map(catalog.map(product => [String(product.id), product]));
                menuState = current && result.source === 'live' ? 'ready' : menuProducts ? 'preview' : 'error';
                if (menuProducts) {
                    for (const [id, card] of cards) {
                        if (!menuProducts.has(id)) {
                            card.remove();
                            cards.delete(id);
                        }
                    }
                    for (const [id, product] of menuProducts) {
                        let card = cards.get(id);
                        if (card) {
                            updateMenuCard(card, id, product);
                        } else {
                            card = template.content.firstElementChild.cloneNode(true);
                            updateMenuCard(card, id, product);
                            initCardChipInteractions(card);
                            initHeartFavorites(card);
                            cards.set(id, card);
                            grid.append(card);
                        }
                    }
                    renderBagFavorites();
                }
                document.getElementById('bagCheckoutBtn').disabled = !cartItems.length || menuState !== 'ready';
                grid.setAttribute('aria-busy', 'false');
                errorMessage.hidden = menuState === 'ready';
                applyMenuFilters();
            } while (pending);
            return menuState === 'ready' ? menuProducts : null;
        })().finally(() => { inFlight = null; });
        return inFlight;
    }

    refreshMenu = sync;
    for (const event of ['product:created', 'product:updated', 'product:deleted']) client?.on(event, sync);
    document.getElementById('retryMenu').addEventListener('click', sync);
    const refreshVisibleMenu = () => { if (!document.hidden) sync(); };
    document.addEventListener('visibilitychange', refreshVisibleMenu);
    window.addEventListener('pageshow', event => { if (event.persisted) sync(); });
    setInterval(refreshVisibleMenu, 15000);
    sync();
}


