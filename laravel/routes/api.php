<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\AuthController;

/*
|--------------------------------------------------------------------------
| KKEOPI Coffee Shop API Routes
|--------------------------------------------------------------------------
| Simple, clean, and functional API routes.
*/

// Products API 
Route::get('/products', [ProductController::class, 'index']);
Route::get('/products/{id}', [ProductController::class, 'show']);

// Supabase Auth Integration API
Route::post('/auth/sync', [AuthController::class, 'syncUser']);
Route::get('/auth/config', [AuthController::class, 'config']);
Route::get('/auth/me', [AuthController::class, 'me']);
