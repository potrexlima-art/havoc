package com.havoc.topografia;

import android.accounts.Account;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthException;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.UserRecoverableAuthException;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "HavocGoogleDriveAuth")
public class GoogleDriveAuthPlugin extends Plugin {
    private static final String DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
    private static final String OAUTH_SCOPE = "oauth2:" + DRIVE_FILE_SCOPE;
    private static final long TOKEN_TTL_MS = 50L * 60L * 1000L;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private String pendingEmail = "";
    private String pendingDisplayName = "";

    private GoogleSignInClient buildClient() {
        GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestScopes(new Scope(DRIVE_FILE_SCOPE))
            .build();
        return GoogleSignIn.getClient(getActivity(), gso);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Atividade Android indisponível.");
            return;
        }
        Intent intent = buildClient().getSignInIntent();
        startActivityForResult(call, intent, "handleSignInResult");
    }

    @ActivityCallback
    private void handleSignInResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getData() == null) {
            call.reject("Login Google cancelado.");
            return;
        }
        try {
            Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
            GoogleSignInAccount account = task.getResult(ApiException.class);
            if (account == null || account.getAccount() == null) {
                call.reject("Não foi possível obter a conta Google.");
                return;
            }
            pendingEmail = account.getEmail() != null ? account.getEmail() : "";
            pendingDisplayName = account.getDisplayName() != null ? account.getDisplayName() : "";
            fetchTokenAsync(call, account.getAccount(), pendingEmail, pendingDisplayName, true);
        } catch (ApiException e) {
            call.reject("Falha no login Google (código " + e.getStatusCode() + "): " + e.getMessage());
        }
    }

    @ActivityCallback
    private void handleConsentResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            call.reject("Permissão ao Google Drive cancelada pelo usuário.");
            return;
        }
        GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
        if (account == null || account.getAccount() == null) {
            call.reject("Conta Google não encontrada após consentimento.");
            return;
        }
        String email = account.getEmail() != null ? account.getEmail() : pendingEmail;
        String displayName = account.getDisplayName() != null ? account.getDisplayName() : pendingDisplayName;
        fetchTokenAsync(call, account.getAccount(), email, displayName, false);
    }

    @PluginMethod
    public void restoreSession(PluginCall call) {
        GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
        if (account == null || account.getAccount() == null) {
            JSObject out = new JSObject();
            out.put("signedIn", false);
            call.resolve(out);
            return;
        }
        if (!GoogleSignIn.hasPermissions(account, new Scope(DRIVE_FILE_SCOPE))) {
            JSObject out = new JSObject();
            out.put("signedIn", true);
            out.put("tokenExpired", true);
            out.put("email", account.getEmail() != null ? account.getEmail() : "");
            out.put("displayName", account.getDisplayName() != null ? account.getDisplayName() : "");
            call.resolve(out);
            return;
        }
        String email = account.getEmail() != null ? account.getEmail() : "";
        String displayName = account.getDisplayName() != null ? account.getDisplayName() : "";
        fetchTokenAsync(call, account.getAccount(), email, displayName, false);
    }

    @PluginMethod
    public void refreshToken(PluginCall call) {
        String oldToken = call.getString("oldToken", "");
        GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
        if (account == null || account.getAccount() == null) {
            JSObject out = new JSObject();
            out.put("signedIn", false);
            call.resolve(out);
            return;
        }
        final Account androidAccount = account.getAccount();
        final String email = account.getEmail() != null ? account.getEmail() : "";
        final String displayName = account.getDisplayName() != null ? account.getDisplayName() : "";
        executor.execute(() -> {
            if (oldToken != null && !oldToken.isEmpty()) {
                try {
                    GoogleAuthUtil.clearToken(getContext(), oldToken);
                } catch (Exception ignored) {
                    // Best effort token clear
                }
            }
            fetchTokenOnCurrentThread(call, androidAccount, email, displayName, false);
        });
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        String oldToken = call.getString("oldToken", "");
        executor.execute(() -> {
            if (oldToken != null && !oldToken.isEmpty()) {
                try {
                    GoogleAuthUtil.clearToken(getContext(), oldToken);
                } catch (Exception ignored) {
                    // Best effort token clear
                }
            }
            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> {
                    buildClient().signOut().addOnCompleteListener(task -> {
                        JSObject out = new JSObject();
                        out.put("ok", true);
                        call.resolve(out);
                    });
                });
            } else {
                JSObject out = new JSObject();
                out.put("ok", true);
                call.resolve(out);
            }
        });
    }

    private void fetchTokenAsync(
        PluginCall call,
        Account account,
        String email,
        String displayName,
        boolean launchConsentOnRecoverable
    ) {
        executor.execute(() ->
            fetchTokenOnCurrentThread(call, account, email, displayName, launchConsentOnRecoverable)
        );
    }

    private void fetchTokenOnCurrentThread(
        PluginCall call,
        Account account,
        String email,
        String displayName,
        boolean launchConsentOnRecoverable
    ) {
        try {
            String token = GoogleAuthUtil.getToken(getContext(), account, OAUTH_SCOPE);
            JSObject out = new JSObject();
            out.put("signedIn", true);
            out.put("tokenExpired", false);
            out.put("email", email);
            out.put("displayName", displayName);
            out.put("accessToken", token);
            out.put("expiresAtMs", System.currentTimeMillis() + TOKEN_TTL_MS);
            call.resolve(out);
        } catch (UserRecoverableAuthException e) {
            Intent recovery = e.getIntent();
            if (launchConsentOnRecoverable && recovery != null && getActivity() != null) {
                getActivity().runOnUiThread(() ->
                    startActivityForResult(call, recovery, "handleConsentResult")
                );
            } else {
                JSObject out = new JSObject();
                out.put("signedIn", true);
                out.put("tokenExpired", true);
                out.put("email", email);
                out.put("displayName", displayName);
                call.resolve(out);
            }
        } catch (IOException e) {
            call.reject("Sem conexão ao renovar token do Google Drive: " + e.getMessage());
        } catch (GoogleAuthException e) {
            JSObject out = new JSObject();
            out.put("signedIn", true);
            out.put("tokenExpired", true);
            out.put("email", email);
            out.put("displayName", displayName);
            call.resolve(out);
        }
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
