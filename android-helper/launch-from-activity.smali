# Optional alternative: call this from a valid Activity method if you are not
# changing the target manifest launcher. Register VerificationActivity first.
new-instance v0, Landroid/content/Intent;
const-class v1, Lcom/hifin/verification/VerificationActivity;
invoke-direct {v0, p0, v1}, Landroid/content/Intent;-><init>(Landroid/content/Context;Ljava/lang/Class;)V
invoke-virtual {p0, v0}, Landroid/app/Activity;->startActivity(Landroid/content/Intent;)V
invoke-virtual {p0}, Landroid/app/Activity;->finish()V
