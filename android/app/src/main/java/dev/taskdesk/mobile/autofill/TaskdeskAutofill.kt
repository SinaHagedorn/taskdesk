package dev.taskdesk.mobile.autofill

import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import dev.taskdesk.mobile.tr
import dev.taskdesk.mobile.vault.Passwords
import dev.taskdesk.mobile.vault.PwMatch

/**
 * Taskdesk as the phone's autofill service (docs/passwords.md, "On the phone"). It answers from the phone's copy of
 * the vaults at once, without the network and without opening anything: the logins that fit the page (a known
 * browser's address) or the app (`androidapp://` in the login), plus "Pick a Taskdesk login". Each suggestion is
 * locked; choosing it opens FillActivity, which asks for the approval and only then opens the vault and fills. A
 * screen with a password field also offers to save what was typed (SaveActivity).
 */
class TaskdeskAutofill : AutofillService() {
    override fun onFillRequest(request: FillRequest, cancellationSignal: CancellationSignal, callback: FillCallback) {
        val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess(null)
        val f = Fields.parse(structure)
        // Never into Taskdesk itself, and nothing without fields or without vaults this phone can open.
        if (!f.fillable || f.pkg == packageName || !Passwords.usable()) return callback.onSuccess(null)
        Passwords.load(this)
        val vaults = Passwords.list.value?.vaults.orEmpty()
        if (vaults.isEmpty()) return callback.onSuccess(null)
        val domain = PwMatch.trustedDomain(f.pkg, f.webDomain)
        val target = domain ?: FillActivity.appLabel(this, f.pkg)
        val r = FillResponse.Builder()
        // Offer to save what is typed into a password field (a vault's public key is enough to seal it).
        if (f.password.isNotEmpty()) {
            val save = SaveInfo.Builder(SaveInfo.SAVE_DATA_TYPE_PASSWORD or (if (f.username.isNotEmpty()) SaveInfo.SAVE_DATA_TYPE_USERNAME else 0), f.password.toTypedArray())
            if (f.username.isNotEmpty()) save.setOptionalIds(f.username.toTypedArray())
            r.setSaveInfo(save.build())
        }
        if (vaults.none { it.keep != null }) return callback.onSuccess(if (f.password.isNotEmpty()) r.build() else null)
        Passwords.matches(f.pkg, f.webDomain, 4).forEachIndexed { n, m ->
            @Suppress("DEPRECATION")
            val d = Dataset.Builder(FillActivity.row(this, m.item.title, listOfNotNull(m.item.user?.takeIf { it.isNotEmpty() }, m.vault.name).joinToString(" · ")))
            @Suppress("DEPRECATION") f.all.forEach { d.setValue(it, null) }
            d.setAuthentication(FillActivity.autofill(this, f, target, m, n).intentSender)
            r.addDataset(d.build())
        }
        @Suppress("DEPRECATION")
        val pick = Dataset.Builder(FillActivity.row(this, "Taskdesk", tr("Pick a login")))
        @Suppress("DEPRECATION") f.all.forEach { pick.setValue(it, null) }
        pick.setAuthentication(FillActivity.autofill(this, f, target, null, 99).intentSender)
        r.addDataset(pick.build())
        callback.onSuccess(r.build())
    }

    /**
     * The person tapped Save in the system's sheet: SaveActivity shows the login and the vault, asks for the approval,
     * seals the fields here and sends them (docs/passwords.md, "Saving from other apps"). Nothing is stored before that.
     */
    override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
        val screens = request.fillContexts.map { Fields.parse(it.structure) }
        val last = screens.lastOrNull()
        val login = Fields.loginOf(screens.map { it.typedUser to it.typedPassword })
        if (last == null || login == null || last.pkg == packageName) return callback.onSuccess()
        callback.onSuccess(SaveActivity.autofill(this, last.pkg, last.webDomain, login.first, login.second).intentSender)
    }
}
