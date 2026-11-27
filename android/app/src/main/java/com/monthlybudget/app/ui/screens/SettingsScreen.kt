package com.monthlybudget.app.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.DarkMode
import androidx.compose.material.icons.outlined.FileOpen
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.UploadFile
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.monthlybudget.app.data.excel.ExcelTransactionImporter
import com.monthlybudget.app.ui.ExcelImportUiState
import com.monthlybudget.app.ui.theme.ClearBalanceColors

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    isDarkTheme: Boolean,
    excelImportState: ExcelImportUiState,
    onToggleDarkTheme: (Boolean) -> Unit,
    onImportExcel: (uri: Uri, password: String) -> Unit,
    onClearImportState: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var selectedUri by remember { mutableStateOf<Uri?>(null) }
    var selectedFileName by remember { mutableStateOf<String?>(null) }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }

    val filePickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            selectedUri = uri
            selectedFileName = ExcelTransactionImporter.resolveFileName(context, uri)
            onClearImportState()
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = ClearBalanceColors.Surface,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "설정",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = ClearBalanceColors.OnSurface
                    )
                    Text(
                        text = "화면 테마 및 암호화된 엑셀 불러오기",
                        fontSize = 11.sp,
                        color = ClearBalanceColors.Outline
                    )
                }
                IconButton(onClick = onDismiss) {
                    Icon(
                        imageVector = Icons.Outlined.Close,
                        contentDescription = "설정 닫기",
                        tint = ClearBalanceColors.OnSurfaceVariant
                    )
                }
            }

            HorizontalDivider(color = ClearBalanceColors.SurfaceContainer)

            // 1. Dark Theme Toggle Card
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .background(ClearBalanceColors.SurfaceContainerLow, RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = if (isDarkTheme) Icons.Outlined.DarkMode else Icons.Outlined.LightMode,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary
                            )
                        }
                        Column {
                            Text(
                                text = "다크 테마",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = if (isDarkTheme) "어두운 다크 테마 적용 중" else "밝은 라이트 테마 적용 중",
                                fontSize = 11.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                    }

                    Switch(
                        checked = isDarkTheme,
                        onCheckedChange = onToggleDarkTheme,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = ClearBalanceColors.Primary
                        )
                    )
                }
            }

            // 2. Encrypted Excel Import Card
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = ClearBalanceColors.SurfaceContainerLowest,
                border = BorderStroke(1.dp, ClearBalanceColors.SurfaceContainer)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(40.dp)
                                .background(ClearBalanceColors.Emerald50, RoundedCornerShape(12.dp)),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.UploadFile,
                                contentDescription = null,
                                tint = ClearBalanceColors.Primary
                            )
                        }
                        Column {
                            Text(
                                text = "엑셀 거래내역 불러오기",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = ClearBalanceColors.OnSurface
                            )
                            Text(
                                text = "비밀번호로 잠긴 .xlsx / .xls / .csv 파일 지원",
                                fontSize = 11.sp,
                                color = ClearBalanceColors.Outline
                            )
                        }
                    }

                    OutlinedButton(
                        onClick = {
                            filePickerLauncher.launch(
                                arrayOf(
                                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                    "application/vnd.ms-excel",
                                    "text/csv",
                                    "text/comma-separated-values",
                                    "*/*"
                                )
                            )
                        },
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, ClearBalanceColors.Primary.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.FileOpen,
                            contentDescription = null,
                            tint = ClearBalanceColors.Primary,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = selectedFileName ?: "엑셀 파일 선택하기",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = ClearBalanceColors.OnSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }

                    OutlinedTextField(
                        value = password,
                        onValueChange = {
                            password = it
                            if (excelImportState is ExcelImportUiState.Error) {
                                onClearImportState()
                            }
                        },
                        label = { Text("파일 비밀번호", fontSize = 12.sp) },
                        placeholder = { Text("암호화되지 않은 파일은 비워두세요", fontSize = 12.sp) },
                        singleLine = true,
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Outlined.Lock,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                        },
                        trailingIcon = {
                            IconButton(onClick = { showPassword = !showPassword }) {
                                Icon(
                                    imageVector = if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                    contentDescription = if (showPassword) "비밀번호 숨기기" else "비밀번호 보기",
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        },
                        visualTransformation = if (showPassword) {
                            VisualTransformation.None
                        } else {
                            PasswordVisualTransformation()
                        },
                        modifier = Modifier.fillMaxWidth()
                    )

                    when (excelImportState) {
                        is ExcelImportUiState.Error -> {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = ClearBalanceColors.Rose50,
                                border = BorderStroke(1.dp, ClearBalanceColors.Secondary.copy(alpha = 0.3f))
                            ) {
                                Text(
                                    text = excelImportState.message,
                                    fontSize = 12.sp,
                                    color = ClearBalanceColors.Secondary,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp)
                                )
                            }
                        }
                        is ExcelImportUiState.Success -> {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = ClearBalanceColors.Emerald50,
                                border = BorderStroke(1.dp, ClearBalanceColors.Emerald100)
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.CheckCircle,
                                        contentDescription = null,
                                        tint = ClearBalanceColors.Primary,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Column {
                                        Text(
                                            text = "신규 ${excelImportState.summary.importedCount}건 불러오기 완료",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = ClearBalanceColors.PrimaryContainer
                                        )
                                        Text(
                                            text = "인식 ${excelImportState.summary.totalParsed}건 · 기존 알림/내역과 중복 ${excelImportState.summary.skippedDuplicateCount}건 제외",
                                            fontSize = 11.sp,
                                            color = ClearBalanceColors.OnSurfaceVariant
                                        )
                                    }
                                }
                            }
                        }
                        else -> Unit
                    }

                    Button(
                        onClick = {
                            val uri = selectedUri ?: return@Button
                            onImportExcel(uri, password)
                        },
                        enabled = selectedUri != null && excelImportState !is ExcelImportUiState.Loading,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = ClearBalanceColors.Primary,
                            contentColor = Color.White
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(46.dp)
                    ) {
                        if (excelImportState is ExcelImportUiState.Loading) {
                            CircularProgressIndicator(
                                color = Color.White,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("복호화 및 불러오는 중...", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        } else {
                            Text("엑셀 불러오기", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    Text(
                        text = "푸시 알림으로 이미 기록된 거래와 일시·금액·내용이 일치하는 엑셀 행은 중복 합산하지 않습니다.",
                        fontSize = 11.sp,
                        color = ClearBalanceColors.Outline
                    )
                }
            }
        }
    }
}
