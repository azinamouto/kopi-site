/**
 * KKEOPI Coffee — Browser + Supabase Direct Client SDK
 * Connects directly from the browser to Supabase PostgreSQL + Supabase Auth + Realtime,
 * with cross-tab BroadcastChannel and optional Node API sync. No XAMPP required.
 */

function cleanSupabaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let url = raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!url || url.includes('YOUR_SUPABASE_URL') || url.startsWith('MY_')) return '';
  // Strip trailing /rest/v1/ or /rest/v1 or /
  url = url
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/rest\/?$/i, '')
    .replace(/\/+$/, '');
  return url;
}

class KkeopiClient {
  constructor() {
    this.baseUrl = this.resolveBaseUrl();
    this.ws = null;
    this.wsConnected = false;
    this.wsAttempts = 0;
    this.pollingTimer = null;
    this.broadcastChannel = null;
    this.realtimeChannel = null;
    this.listeners = new Map();
    this.currentUser = this.loadUser();
    this.session = null;
    this.ownerSession = null;
    this.supabase = null;
    this.supabaseInitPromise = null;
    this.audioCtx = null;

    this.initBroadcastChannel();
    this.initSupabase();
    this.initWebSocket();
  }

  resolveBaseUrl() {
    // API routes are rooted at /api, including when the staff page uses the
    // extensionless /kkeopisecretportal URL.
    return window.location.origin;
  }

  initBroadcastChannel() {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.broadcastChannel = new BroadcastChannel('kkeopi_live_bus');
        this.broadcastChannel.onmessage = (event) => {
          const msg = event.data;
          if (msg && msg.type) {
            this.emit(msg.type, msg.payload || msg);
          }
        };
      }
    } catch {
      // BroadcastChannel not supported
    }
  }

  broadcastCrossTab(type, payload) {
    try {
      if (this.broadcastChannel) {
        this.broadcastChannel.postMessage({ type, payload, timestamp: Date.now() });
      }
    } catch {
      // Ignore
    }
  }

  // --- SUPABASE DIRECT BROWSER INITIALIZATION ---
  async initSupabase() {
    if (this.supabaseInitPromise) return this.supabaseInitPromise;

    this.supabaseInitPromise = (async () => {
      try {
        const supabaseUrl = cleanSupabaseUrl(window.KKEOPI_CONFIG?.supabaseUrl);
        const supabaseAnonKey = (window.KKEOPI_CONFIG?.supabaseAnonKey || '').trim();
        if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) || !supabaseAnonKey) return null;

        // Ensure @supabase/supabase-js is loaded in browser
        if (!window.supabase || !window.supabase.createClient) {
          await new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
            script.onload = resolve;
            script.onerror = resolve;
            document.head.appendChild(script);
          });
        }

        if (!window.supabase || !window.supabase.createClient) {
          return null;
        }

        // Initialize Supabase client directly in the browser
        this.supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
            storage: window.localStorage,
          },
        });

        // Subscribe to public menu changes only
        void this.setupSupabaseRealtime();
        window.addEventListener('online', () => { void this.setupSupabaseRealtime(); });
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) void this.setupSupabaseRealtime();
        });

        // Listen to Supabase Auth state changes
        this.supabase.auth.onAuthStateChange((event, session) => {
          if (session && session.user) {
            setTimeout(() => { void this.handleSupabaseSession(session); }, 0);
          } else if (event === 'SIGNED_OUT') {
            this.handleSignOut();
          }
        });

        // Check existing Supabase session on startup
        const { data: sessionData } = await this.supabase.auth.getSession();
        if (sessionData && sessionData.session && sessionData.session.user) {
          await this.handleSupabaseSession(sessionData.session);
        }

        // Start lightweight polling for the staff order queue
        this.startPollingFallback();

        return this.supabase;
      } catch (err) {
        console.warn('[KKEOPI Supabase] Init notice:', err?.message || err);
        return null;
      }
    })();

    return this.supabaseInitPromise;
  }

  async setupSupabaseRealtime() {
    if (!this.supabase || this.realtimeChannel || this.realtimeProbe || navigator.onLine === false) return;
    this.realtimeProbe = true;
    try {
      const { error } = await this.supabase.from('products').select('id').limit(1);
      if (error) return;
      const channel = this.supabase
        .channel('kkeopi-realtime-db')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'products' },
          (payload) => {
            if (payload.eventType === 'INSERT' && payload.new) {
              this.emit('product:created', payload.new);
            } else if (payload.eventType === 'UPDATE' && payload.new) {
              this.emit('product:updated', payload.new);
            } else if (payload.eventType === 'DELETE' && payload.old) {
              this.emit('product:deleted', { id: payload.old.id });
            }
          }
        )
        .subscribe((status) => {
          if (this.realtimeChannel !== channel) return;
          if (status === 'SUBSCRIBED') {
            this.emit('ws:status', { connected: true, mode: 'supabase-realtime' });
          } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
            this.realtimeChannel = null;
            void this.supabase.removeChannel(channel);
            this.emit('ws:status', { connected: false, mode: 'polling' });
          }
        });
      this.realtimeChannel = channel;
    } catch {
      // Realtime optional; polling + BroadcastChannel also active
    } finally {
      this.realtimeProbe = false;
    }
  }

  async ensureSupabase() {
    if (!this.supabase) {
      await this.initSupabase();
    }
    return this.supabase;
  }

  async handleSupabaseSession(session) {
    const sUser = session.user;
    const fullName =
      sUser.user_metadata?.full_name ||
      sUser.user_metadata?.name ||
      sUser.email?.split('@')[0] ||
      'Valued Customer';
    const avatar =
      sUser.user_metadata?.avatar_url ||
      sUser.user_metadata?.picture ||
      `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(sUser.id)}`;

    const user = {
      id: sUser.id,
      email: sUser.email || '',
      name: fullName,
      avatar: avatar,
      role: 'CUSTOMER',
    };

    this.session = session;
    this.currentUser = user;
    localStorage.setItem('kkeopi_user', JSON.stringify(user));

    // Upsert user directly into Supabase `users` table
    try {
      if (this.supabase) {
        await this.supabase.from('users').upsert(
          [
            {
              id: user.id,
              name: user.name,
              email: user.email,
              profile_image: user.avatar,
              role: 'CUSTOMER',
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'id' }
        );
      }
    } catch {
      // Ignore user upsert error
    }

    this.emit('auth:change', user);
  }

  handleSignOut() {
    this.currentUser = null;
    this.session = null;
    localStorage.removeItem('kkeopi_user');
    this.emit('auth:change', null);
  }

  async signInWithGoogle() {
    await this.ensureSupabase();
    if (!this.supabase) {
      throw new Error('Google sign-in is unavailable. Check the Supabase connection.');
    }

    const redirectUrl = window.location.origin + window.location.pathname;

    const { data, error } = await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });

    if (error) {
      throw error;
    }

    return data;
  }

  async googleLogin() {
    return this.signInWithGoogle();
  }

  async logout() {
    try {
      if (this.supabase) {
        await this.supabase.auth.signOut();
      }
    } catch {
      // Ignore
    }
    this.handleSignOut();
  }

  async staffRequest(path, method, body) {
    try {
      const response = await fetch(`${this.baseUrl}/api/${path}`, {
        method, credentials: 'same-origin', cache: 'no-store',
        headers: this.getAuthHeaders(), body: body === undefined ? undefined : JSON.stringify(body),
      });
      return await response.json();
    } catch {
      throw new Error('Could not reach the staff service. Open this page from the running app and try again.');
    }
  }

  async restoreAdminSession() {
    try {
      const result = await this.staffRequest('staff-session', 'GET');
      this.ownerSession = result.success ? result.data : null;
    } catch {
      this.ownerSession = null;
    }
    if (!this.ownerSession) await this.ensureSupabase();
  }

  async adminLogin(username, password) {
    const login = username.trim();
    if (!login.includes('@')) {
      const result = await this.staffRequest('staff-session', 'POST', { username: login, password });
      if (!result.success || !result.data?.name) throw new Error(result.error || 'Could not sign in. Please try again.');
      this.ownerSession = result.data;
      return;
    }
    const supabase = await this.ensureSupabase();
    if (!supabase) throw new Error('Staff sign-in is unavailable.');
    const { data, error } = await supabase.auth.signInWithPassword({ email: login, password });
    if (error || !data.session) throw new Error('Invalid email or password.');
    if (!['staff', 'admin'].includes(data.user?.app_metadata?.role)) {
      await supabase.auth.signOut();
      throw new Error('This account does not have staff access.');
    }
    await this.handleSupabaseSession(data.session);
  }

  async adminLogout() {
    if (this.ownerSession) {
      const result = await this.staffRequest('staff-session', 'DELETE', {});
      if (!result.success) throw new Error('Could not sign out.');
      this.ownerSession = null;
    }
    this.session = null;
    await this.logout();
    this.emit('admin:auth', null);
  }

  isAdminAuthenticated() {
    return Boolean(this.ownerSession) || ['staff', 'admin'].includes(this.session?.user?.app_metadata?.role);
  }

  canArchiveOrders() {
    return Boolean(this.ownerSession) || this.session?.user?.app_metadata?.role === 'admin';
  }

  getAdminUser() {
    return this.ownerSession || (this.isAdminAuthenticated() ? this.currentUser : null);
  }

  getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    const token = this.session?.access_token;
    if (token) headers.Authorization = 'Bearer ' + token;
    return headers;
  }

  loadUser() {
    try {
      const stored = localStorage.getItem('kkeopi_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }

  getCurrentUser() {
    return this.currentUser;
  }

  isLoggedIn() {
    return !!this.currentUser;
  }

  isAdmin() {
    return this.isAdminAuthenticated() || (this.currentUser && this.currentUser.role === 'ADMIN');
  }

  // --- AUDIO CHIME (Web Audio API) ---
  playChime(type = 'order') {
    try {
      if (!this.audioCtx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = 'sine';

      if (type === 'order') {
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);
        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
        osc.start(now);
        osc.stop(now + 0.6);
      } else if (type === 'ready') {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.12);
        osc.frequency.setValueAtTime(783.99, now + 0.24);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
        osc.start(now);
        osc.stop(now + 0.8);
      } else {
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
        osc.start(now);
        osc.stop(now + 0.4);
      }

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
    } catch {
      // Audio blocked until user interaction
    }
  }

  // --- WEBSOCKETS + SUPABASE REALTIME POLLING ---
  initWebSocket() {
    if (window.KKEOPI_CONFIG?.disableLocalWebSocket) {
      this.startPollingFallback();
      return;
    }
    if (window.location.protocol === 'file:') {
      this.startPollingFallback();
      return;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.wsConnected = true;
        this.wsAttempts = 0;
        this.emit('ws:status', { connected: true, mode: 'websocket' });
      };

      this.ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type) {
            this.emit(msg.type, msg.payload || msg);
          }
        } catch {
          // Ignore
        }
      };

      this.ws.onclose = () => {
        this.wsConnected = false;
        this.wsAttempts++;
        this.startPollingFallback();
      };

      this.ws.onerror = () => {
        this.startPollingFallback();
      };
    } catch {
      this.startPollingFallback();
    }
  }

  startPollingFallback() {
    if (!this.wsConnected && !this.realtimeChannel) this.emit('ws:status', { connected: false, mode: 'polling' });
    if (this.pollingTimer) return;
    this.pollingTimer = setInterval(() => {
      this.emit('poll:tick', { timestamp: Date.now() });
    }, 4000);
  }

  sendWs(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(data));
    }
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.listeners.get(event)?.delete(callback);
  }

  emit(event, data) {
    if (this.listeners.has(event)) {
      for (const cb of this.listeners.get(event)) {
        cb(data);
      }
    }
  }

  normalizeOrder(raw) {
    if (!raw) return null;
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items = rawItems.map((it) => {
      const unitPrice = Number(it.price ?? it.product_price ?? 0);
      const qty = Math.max(1, Number(it.quantity || 1));
      return {
        ...it,
        price: unitPrice,
        product_price: unitPrice,
        quantity: qty,
        subtotal: Number(it.subtotal ?? unitPrice * qty),
      };
    });
    return {
      ...raw,
      total_amount: Number(raw.total_amount || 0),
      items,
    };
  }

  // =========================================================================
  // DIRECT SUPABASE DATABASE OPERATIONS (Works directly in browser!)
  // =========================================================================

  // 1. PRODUCTS
  async getProducts(category = '') {
    if (window.location.protocol !== 'file:') {
      try {
        const url = new URL('/api/products', this.baseUrl);
        if (category) url.searchParams.set('category', category);
        const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6500) });
        if (response.ok) {
          const result = await response.json();
          if (result?.success && Array.isArray(result.data)) return result;
        }
      } catch {}
    }
    const sb = this.supabase;
    if (sb) {
      try {
        let query = sb.from('products').select('*').order('created_at', { ascending: false });
        if (category && category !== 'all') {
          query = query.eq('category', category);
        }
        const { data, error } = await query.abortSignal(AbortSignal.timeout(4500));
        if (!error && Array.isArray(data)) {
          return { success: true, source: 'browse', data };
        }
      } catch (e) {
        console.warn('[Supabase] getProducts error:', e);
      }
    }

    return { success: false, error: 'Menu unavailable' };
  }

  async getProduct(id) {
    const sb = await this.ensureSupabase();
    if (sb) {
      try {
        const { data, error } = await sb.from('products').select('*').eq('id', id).single();
        if (!error && data) {
          return { success: true, data };
        }
      } catch {
        // Fallback
      }
    }
    const res = await fetch(`${this.baseUrl}/api/products/${id}`, {
      headers: this.getAuthHeaders(),
    });
    return res.json();
  }

  async changeStaffProduct(method, data, event) {
    const result = await this.staffRequest('staff-products', method, data);
    if (result.success) {
      this.broadcastCrossTab(event, result.data);
      this.emit(event, result.data);
    }
    return result;
  }

  async createProduct(productData) {
    if (this.ownerSession) return this.changeStaffProduct('POST', productData, 'product:created');
    const sb = await this.ensureSupabase();
    if (sb) {
      try {
        const id =
          String(productData.name || 'product')
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') +
          '-' +
          Math.floor(100 + Math.random() * 900);
        const now = new Date().toISOString();
        const newProd = {
          id,
          name: String(productData.name || '').trim(),
          description: String(productData.description || '').trim(),
          price: Number(productData.price || 0),
          image:
            productData.image ||
            'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=800&q=80',
          category: productData.category || 'Coffee',
          is_available: productData.is_available !== undefined ? Boolean(productData.is_available) : true,
          created_at: now,
          updated_at: now,
        };

        const { data, error } = await sb.from('products').insert([newProd]).select().single();
        if (error) {
          return { success: false, error: error.message };
        }
        this.broadcastCrossTab('product:created', data);
        this.emit('product:created', data);
        return { success: true, data };
      } catch (err) {
        return { success: false, error: err.message || 'Failed to create product' };
      }
    }

    const res = await fetch(`${this.baseUrl}/api/products`, {
      method: 'POST',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(productData),
    });
    return res.json();
  }

  async updateProduct(id, productData) {
    if (this.ownerSession) return this.changeStaffProduct('PATCH', { ...productData, id }, 'product:updated');
    const sb = await this.ensureSupabase();
    if (sb) {
      try {
        const updates = {
          ...productData,
          updated_at: new Date().toISOString(),
        };
        const { data, error } = await sb
          .from('products')
          .update(updates)
          .eq('id', id)
          .select()
          .single();
        if (error) {
          return { success: false, error: error.message };
        }
        this.broadcastCrossTab('product:updated', data);
        this.emit('product:updated', data);
        return { success: true, data };
      } catch (err) {
        return { success: false, error: err.message || 'Failed to update product' };
      }
    }

    const res = await fetch(`${this.baseUrl}/api/products/${id}`, {
      method: 'PUT',
      headers: this.getAuthHeaders(),
      body: JSON.stringify(productData),
    });
    return res.json();
  }

  async deleteProduct(id) {
    if (this.ownerSession) return this.changeStaffProduct('DELETE', { id }, 'product:deleted');
    const sb = await this.ensureSupabase();
    if (sb) {
      try {
        const { error } = await sb.from('products').delete().eq('id', id);
        if (error) {
          return { success: false, error: error.message };
        }
        this.broadcastCrossTab('product:deleted', { id });
        this.emit('product:deleted', { id });
        return { success: true };
      } catch (err) {
        return { success: false, error: err.message || 'Failed to delete product' };
      }
    }

    const res = await fetch(`${this.baseUrl}/api/products/${id}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders(),
    });
    return res.json();
  }

  async orderRequest(method, data) {
    if (this.ownerSession && method !== 'POST') return this.staffRequest('orders', method, data);
    await this.ensureSupabase();
    const response = await fetch(this.baseUrl + '/api/orders', {
      method,
      headers: this.getAuthHeaders(),
      body: data === undefined ? undefined : JSON.stringify(data),
      cache: 'no-store',
    });
    return response.json();
  }

  getOrders(view = 'recent') {
    return view === 'recent' ? this.orderRequest('GET') : this.staffRequest(`orders?view=${encodeURIComponent(view)}`, 'GET');
  }

  archiveFinishedOrders(password) {
    return this.staffRequest('orders', 'PATCH', { action: 'archive_finished', password });
  }

  restoreArchivedOrder(id, password) {
    return this.staffRequest('orders', 'PATCH', { action: 'restore_archived', id: Number(id), password });
  }

  createOrder(orderData) {
    return this.orderRequest('POST', orderData);
  }

  updateOrderStatus(id, status) {
    return this.orderRequest('PATCH', { id: Number(id), status });
  }

  async getStats() {
    const ordersRes = await this.getOrders();
    if (ordersRes && ordersRes.success && Array.isArray(ordersRes.data)) {
      const orders = ordersRes.data;
      return {
        success: true,
        data: {
          pendingOrders: orders.filter((o) => o.status === 'PENDING').length,
          preparingOrders: orders.filter((o) => o.status === 'PREPARING').length,
          readyOrders: orders.filter((o) => o.status === 'READY').length,
          completedOrders: orders.filter((o) => o.status === 'COMPLETED').length,
          totalOrders: orders.length,
          totalRevenue: orders
            .filter((o) => o.status !== 'CANCELLED')
            .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0),
        },
      };
    }

    const res = await fetch(`${this.baseUrl}/api/stats`, {
      headers: this.getAuthHeaders(),
    });
    return res.json();
  }

  async getSupabaseStatus() {
    const sb = await this.ensureSupabase();
    let connected = false;
    if (sb) {
      try {
        connected = !(await sb.from('products').select('id').limit(1)).error;
      } catch {
        // A configured client is not proof of connectivity.
      }
    }
    return {
      success: true,
      data: {
        connected,
        url: cleanSupabaseUrl(window.KKEOPI_CONFIG?.supabaseUrl),
        tablesReady: connected,
        message: connected ? 'Supabase products reachable' : 'Supabase products unavailable',
      },
    };
  }
}

// Global Singleton
window.kopiClient = new KkeopiClient();
