type T = (key: string, params?: Record<string, string | number>) => string;

export function createProductFlowCopy(t: T) {
	return {
		back: t('store_create_back'),
		title: t('store_create_title'),
		description: t('store_create_desc'),
		statusPublished: t('store_create_published'),
		statusPublishing: t('store_create_publishing'),
		statusDraft: t('store_create_draft'),
		publishProgress: t('store_create_progress'),
		productPublished: t('store_create_published_title'),
		publishingProduct: t('store_create_publishing_title'),
		publishedDescription: t('store_create_published_desc'),
		publishingDescription: t('store_create_publishing_desc'),
		publishLog: t('store_create_publish_log'),
		backToStore: t('store_create_back_to'),
		productInfo: t('store_create_step_info'),
		coverImage: t('store_create_cover_image'),
		cover: t('store_create_cover'),
		changeCover: t('store_create_change_cover'),
		uploadCover: t('store_create_upload_cover'),
		coverClear: t('store_create_cover_clear'),
		noCoverSelected: t('store_create_no_cover'),
		chooseCover: t('store_create_choose_cover'),
		productName: t('store_name'),
		productNamePlaceholder: t('store_create_name_ph'),
		productDescription: t('store_description'),
		productDescriptionPlaceholder: t('store_create_desc_ph'),
		pricing: t('store_create_step_pricing'),
		pricingModel: t('store_create_pricing_model'),
		billingInterval: t('store_create_billing_interval'),
		monthly: t('store_monthly'),
		yearly: t('store_yearly'),
		price: t('store_create_price'),
		pricePlaceholder: t('store_create_price_ph'),
		currency: t('store_create_currency'),
		currencyUsd: 'USD',
		currencyEur: 'EUR',
		resourcesTitle: t('store_create_step_resources'),
		resourcesDescription: t('store_create_resources_desc'),
		grantAll: t('store_create_grant_all'),
		grantAllHint: t('store_create_grant_all_hint'),
		accessDelivery: t('store_create_step_delivery'),
		automaticAccess: t('store_create_auto_access'),
		automaticAccessDescription: t('store_create_auto_access_desc'),
		enabled: t('store_create_enabled'),
		paymentProvider: t('store_create_step_payment'),
		paymentProviderName: t('store_create_payment'),
		paymentPaidDescription: t('store_create_payment_paid'),
		paymentFreeDescription: t('store_create_payment_free'),
		paymentFreeHint: t('store_create_free_hint'),
		connected: t('store_create_connected'),
		paymentProviderSync: t('store_providers'),
		connectProvider: t('store_create_connect'),
		connectProviderDescription: t('store_create_connect_desc'),
		nameOptional: t('store_create_name_optional'),
		verifying: t('store_create_verifying'),
		verified: t('store_create_verified'),
		verify: t('store_create_verify'),
		credentialsValid: t('store_create_credentials_ok'),
		saveDraft: t('store_create_save_draft_btn'),
		publishProduct: t('store_create_publish_btn'),
		billingOneTime: t('store_billing_one_time'),
		billingRecurring: t('store_billing_recurring'),
		billingFree: t('store_billing_free'),
		checklistEmpty: t('store_create_no_scopes'),
		checklistResources: t('store_create_resources'),
		checklistSelectAll: t('store_create_select_all'),
		checklistScopesOne: t('store_scopes_one'),
		checklistScopesMany: t('store_scopes_many'),
		checklistPageOne: t('manage_forms_one_page'),
		checklistPageMany: t('manage_forms_n_pages'),
		checklistThisProject: t('manage_resources_this_project'),
		checklistNotInProject: t('manage_resources_not_in_project'),
		paymentCreem: t('store_payment_creem'),
		paymentCreemHint: t('store_payment_creem_hint'),
		paymentMode: t('store_payment_mode'),
		paymentModeTest: t('store_payment_mode_test'),
		paymentModeLive: t('store_payment_mode_live'),
		paymentApiKey: t('store_payment_api_key'),
		paymentWebhookSecret: t('store_payment_webhook'),
		statusComplete: t('log_status_complete'),
		statusSkipped: t('log_status_skipped'),
		statusRunning: t('log_status_running'),
		statusFailed: t('log_status_failed'),
		statusPending: t('log_status_pending')
	};
}

export function storeCoverPickerCopy(t: T) {
	return {
		label: t('store_cover_image'),
		chooseLabel: t('store_create_change_cover'),
		clearLabel: t('store_create_cover_clear'),
		emptyLabel: t('store_create_no_cover'),
		dialogTitle: t('store_create_choose_cover'),
		dialogDescription: t('search_images'),
		dialogPlaceholder: t('search_images_ph'),
		dialogEmpty: t('no_images'),
		dialogNoMatch: t('no_images_match')
	};
}

export function audienceTagCopy(t: T) {
	return {
		subscriber: t('audience_tag_subscriber'),
		customer: t('audience_tag_customer'),
		member: t('audience_tag_member')
	};
}

export function productResourceChecklistCopy(t: T) {
	return {
		empty: t('store_create_no_scopes'),
		resources: t('store_create_resources'),
		selectAll: t('store_create_select_all'),
		scopesOne: t('store_scopes_one'),
		scopesMany: t('store_scopes_many'),
		pageOne: t('manage_forms_one_page'),
		pageMany: t('manage_forms_n_pages'),
		thisProject: t('manage_resources_this_project'),
		notInProject: t('manage_resources_not_in_project')
	};
}

export function manageHubCopy(t: T) {
	return {
		title: t('manage'),
		breadcrumb: t('manage'),
		liveLabel: t('manage_live'),
		sectionTitle: t('manage_your_app'),
		sectionDescription: t('manage_your_app_desc'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		brandingTitle: t('manage_branding'),
		brandingDescription: t('manage_branding_desc'),
		brandingStatus: t('manage_not_set'),
		themeTitle: t('manage_theme'),
		themeDescription: t('manage_theme_desc'),
		themeStatus: t('manage_not_set'),
		formsTitle: t('manage_forms'),
		formsDescription: t('manage_forms_desc'),
		formsStatus: t('manage_off'),
		resourcesTitle: t('manage_resources'),
		resourcesDescription: t('manage_resources_desc'),
		resourcesStatus: t('manage_off'),
		accessTitle: t('manage_access'),
		accessDescription: t('manage_access_desc'),
		accessStatus: t('manage_off'),
		storeTitle: t('manage_store'),
		storeDescription: t('manage_store_desc'),
		storeStatus: t('manage_off'),
		favoriteLabel: t('favorite_add'),
		unfavoriteLabel: t('favorite_remove')
	};
}

export function manageBrandingCopy(t: T) {
	return {
		title: t('manage_branding'),
		manage: t('manage'),
		breadcrumb: t('manage_branding'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		sectionTitle: t('manage_branding_identity'),
		sectionDescription: t('manage_branding_identity_desc'),
		cardTitle: t('manage_branding'),
		editLabel: t('manage_edit_settings'),
		saveLabel: t('save'),
		savingLabel: t('manage_saving'),
		cancelLabel: t('cancel'),
		titleLabel: t('manage_branding_title_label'),
		logoLabel: t('manage_branding_logo'),
		faviconLabel: t('manage_branding_favicon'),
		navLinksLabel: t('manage_branding_nav'),
		notSet: t('manage_not_set'),
		colLabel: t('nav_label'),
		colUrl: t('nav_url'),
		siteTitleAria: t('manage_branding_title'),
		navHint: t('manage_branding_nav_hint'),
		changeImage: t('change_image'),
		clear: t('clear'),
		chooseImage: t('manage_choose_image'),
		dragToReorder: t('nav_drag'),
		linkLabel: t('nav_label'),
		linkUrl: t('nav_url'),
		linkLabelAria: t('nav_link_label'),
		linkUrlAria: t('nav_link_url'),
		removeLink: t('manage_remove_link'),
		addLink: t('nav_add'),
		newLink: t('manage_new_link'),
		logoName: t('manage_branding_logo_name'),
		faviconName: t('manage_branding_favicon_name'),
		dialogDescription: t('search_images'),
		dialogPlaceholder: t('search_images_ph'),
		dialogEmpty: t('no_images'),
		dialogNoMatch: t('no_images_match')
	};
}

export function manageThemeCopy(t: T) {
	return {
		title: t('manage_theme'),
		manage: t('manage'),
		breadcrumb: t('manage_theme'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		currentTitle: t('manage_theme_current'),
		currentDescription: t('manage_theme_current_desc'),
		loadingTheme: t('manage_theme_loading'),
		noTheme: t('manage_theme_none'),
		active: t('manage_theme_active'),
		allTitle: t('manage_theme_all'),
		allDescription: t('manage_theme_all_desc'),
		filtersAria: t('manage_theme_filters'),
		filterAll: t('manage_theme_filter_all'),
		loadingThemes: t('manage_theme_list_loading'),
		noMatch: t('manage_theme_no_match'),
		noDescription: t('manage_theme_no_description'),
		previewLive: t('manage_theme_preview'),
		useIt: t('manage_theme_use'),
		version: t('manage_theme_version'),
		versionNotSet: t('manage_theme_version_not_set'),
		shortVersion: t('manage_theme_short_version')
	};
}

export function addDomainFlowCopy(t: T) {
	return {
		ariaLabel: t('add_domain_aria'),
		back: t('add_domain_back'),
		title: t('add_domain_title'),
		description: t('add_domain_desc'),
		addingLockedBefore: t('add_domain_adding_before'),
		addingLockedAfter: t('add_domain_adding_after'),
		purposeEmailLower: t('add_domain_purpose_email'),
		purposeWebsiteLower: t('add_domain_purpose_website'),
		options: t('add_domain_options'),
		purpose: t('add_domain_purpose'),
		purposeDescription: t('add_domain_purpose_desc'),
		purposeWebsite: t('add_domain_website'),
		purposeWebsiteHint: t('add_domain_website_hint'),
		purposeEmail: t('add_domain_email'),
		purposeEmailHint: t('add_domain_email_hint'),
		configDns: t('add_domain_dns'),
		configDnsDescription: t('add_domain_dns_desc'),
		manual: t('add_domain_manual'),
		manualHint: t('add_domain_manual_hint'),
		automatic: t('add_domain_automatic'),
		automaticHint: t('add_domain_automatic_hint'),
		dnsProvider: t('add_domain_provider'),
		nameOptional: t('add_domain_name_optional'),
		verifying: t('add_domain_verifying'),
		verified: t('add_domain_verified'),
		verify: t('add_domain_verify'),
		configurationValid: t('add_domain_config_ok'),
		next: t('add_domain_next'),
		enterDomain: t('add_domain_enter'),
		enterDomainHint: t('add_domain_enter_hint'),
		domain: t('add_domain_domain'),
		domainPlaceholder: t('add_domain_hostname_ph'),
		working: t('add_domain_working'),
		continue: t('add_domain_continue'),
		verifyOwnership: t('add_domain_verify_ownership'),
		verifyOwnershipBefore: t('add_domain_ownership_before'),
		verifyOwnershipAfter: t('add_domain_ownership_after'),
		sslDns: t('add_domain_ssl_dns'),
		sslDnsHint: t('add_domain_ssl_hint'),
		issuing: t('add_domain_issuing'),
		issueCertificate: t('add_domain_issue'),
		certificate: t('add_domain_certificate'),
		certificateWaitingBefore: t('add_domain_cert_wait_before'),
		certificateWaitingAfter: t('add_domain_cert_wait_after'),
		issuingSsl: t('add_domain_issuing_title'),
		issuingSslDescription: t('add_domain_issuing_desc'),
		markAsReady: t('add_domain_mark_ready'),
		ready: t('add_domain_ready'),
		readyBefore: '',
		readyAfter: t('add_domain_ready_after'),
		purposeSending: t('add_domain_purpose_sending'),
		done: t('add_domain_done'),
		automaticSetup: t('add_domain_auto_setup'),
		automaticEnter: t('add_domain_auto_enter'),
		automaticSettingUpBefore: t('add_domain_setting_before'),
		automaticSettingUpAfter: t('add_domain_setting_after'),
		startAutomaticSetup: t('add_domain_start_auto'),
		settingUp: t('add_domain_setting_up'),
		automaticWorking: t('add_domain_auto_working'),
		setupProgress: t('add_domain_setup_progress'),
		domainAdded: t('add_domain_added'),
		configuredBefore: '',
		configuredAfter: t('add_domain_configured_after'),
		configuredEmail: t('add_domain_for_email'),
		configuredWebsite: t('add_domain_for_website'),
		backToDomains: t('add_domain_back_to'),
		noRecords: t('add_domain_no_records'),
		recordType: t('add_domain_col_type'),
		recordName: t('add_domain_col_name'),
		recordValue: t('add_domain_col_value'),
		copyValue: t('add_domain_copy_value'),
		providerCloudflare: t('add_domain_provider_cloudflare'),
		providerTencent: t('add_domain_provider_tencent'),
		providerAliyun: t('add_domain_provider_aliyun'),
		providerCloudflareHint: t('add_domain_provider_cloudflare_hint'),
		providerTencentHint: t('add_domain_provider_tencent_hint'),
		providerAliyunHint: t('add_domain_provider_aliyun_hint'),
		fieldApiToken: t('add_domain_field_api_token'),
		fieldSecretId: t('add_domain_field_secret_id'),
		fieldSecretKey: t('add_domain_field_secret_key'),
		fieldAccessKeyId: t('add_domain_field_access_key_id'),
		fieldAccessKeySecret: t('add_domain_field_access_key_secret'),
		stepEnterDomain: t('add_domain_step_enter'),
		stepVerifyOwnership: t('add_domain_step_ownership'),
		stepSslDns: t('add_domain_step_ssl'),
		stepCertificate: t('add_domain_step_certificate'),
		stepReady: t('add_domain_step_ready'),
		phaseRegister: t('add_domain_phase_register'),
		phaseRecords: t('add_domain_phase_records'),
		phaseApply: t('add_domain_phase_apply'),
		phaseVerify: t('add_domain_phase_verify'),
		phaseCert: t('add_domain_phase_cert'),
		phaseReady: t('add_domain_phase_ready'),
		stepsAria: t('setup_steps_aria'),
		statusComplete: t('log_status_complete'),
		statusSkipped: t('log_status_skipped'),
		statusRunning: t('log_status_running'),
		statusFailed: t('log_status_failed'),
		statusPending: t('log_status_pending')
	};
}

export function manageFormsCopy(t: T) {
	return {
		title: t('manage_forms'),
		manage: t('manage'),
		breadcrumb: t('manage_forms'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		sectionTitle: t('manage_forms'),
		sectionDescription: t('manage_forms_section_desc'),
		newForm: t('manage_forms_new'),
		loading: t('manage_forms_loading'),
		empty: t('manage_forms_empty'),
		colTitle: t('manage_forms_col_title'),
		colContacts: t('manage_forms_col_contacts'),
		colId: t('manage_forms_col_id'),
		colPlacement: t('manage_forms_col_placement'),
		colPages: t('manage_forms_col_pages'),
		untitled: t('manage_forms_untitled'),
		copyId: t('manage_forms_copy_id'),
		placementSidebar: t('manage_forms_sidebar'),
		placementBelow: t('manage_forms_below'),
		pagesOne: t('manage_forms_one_page'),
		pagesMany: t('manage_forms_n_pages'),
		allPages: t('manage_forms_all_pages'),
		editForm: t('manage_forms_edit'),
		newFormTitle: t('manage_forms_new_title'),
		editDescription: t('manage_forms_edit_desc'),
		createDescription: t('manage_forms_create_desc'),
		idLabel: t('manage_forms_col_id'),
		copy: t('manage_forms_copy'),
		titleLabel: t('manage_forms_col_title'),
		titleAria: t('manage_forms_col_title'),
		descriptionLabel: t('manage_forms_description'),
		descriptionAria: t('manage_forms_description'),
		pagesLabel: t('manage_forms_col_pages'),
		specifiedPages: t('manage_forms_specified'),
		pagesPlaceholder: t('manage_forms_pages_ph'),
		specifiedPagesAria: t('manage_forms_specified'),
		placementLabel: t('manage_forms_col_placement'),
		cancel: t('cancel'),
		saving: t('manage_saving'),
		save: t('save'),
		createForm: t('manage_forms_create'),
		defaultTitle: t('manage_forms_default_title'),
		defaultDescription: t('manage_forms_default_description')
	};
}

export function manageResourcesCopy(t: T) {
	return {
		title: t('manage_resources'),
		manage: t('manage'),
		breadcrumb: t('manage_resources'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		sectionTitle: t('manage_resources'),
		sectionDescription: t('manage_resources_section_desc'),
		newResource: t('manage_resources_new'),
		loading: t('manage_resources_loading'),
		empty: t('manage_resources_empty'),
		colName: t('manage_resources_col_name'),
		colId: t('manage_resources_col_id'),
		colPages: t('manage_resources_col_pages'),
		colKeys: t('manage_resources_col_keys'),
		colBinding: t('manage_resources_col_binding'),
		copyId: t('manage_resources_copy_id'),
		pagesOne: t('manage_forms_one_page'),
		pagesMany: t('manage_forms_n_pages'),
		notInProject: t('manage_resources_not_in_project'),
		thisProject: t('manage_resources_this_project'),
		emptyKeys: '—',
		slugInvalid: t('manage_resources_slug_invalid'),
		editTitle: t('manage_resources_edit'),
		createTitle: t('manage_resources_create_title'),
		editDescription: t('manage_resources_edit_desc'),
		createDescription: t('manage_resources_create_desc'),
		idLabel: t('manage_resources_col_id'),
		copy: t('manage_resources_copy'),
		slugPlaceholder: t('manage_resources_slug_ph'),
		slugAria: t('manage_resources_id'),
		slugHint: t('manage_resources_id_hint'),
		resourcePrefix: t('manage_resources_prefix'),
		slugFallback: t('manage_resources_slug_fallback'),
		slugHintAfter: t('manage_resources_id_hint_after'),
		displayName: t('manage_resources_display'),
		namePlaceholder: t('manage_resources_name_ph'),
		nameAria: t('manage_resources_name'),
		cancel: t('cancel'),
		saving: t('manage_saving'),
		save: t('save'),
		createResource: t('manage_resources_create')
	};
}

export function manageAccessCopy(t: T) {
	return {
		title: t('manage_access'),
		manage: t('manage'),
		breadcrumb: t('manage_access'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		sectionTitle: t('manage_access_keys'),
		sectionDescription: t('manage_access_section_desc'),
		newKey: t('manage_access_new'),
		loading: t('manage_access_loading'),
		empty: t('manage_access_empty'),
		colKey: t('access_col_key'),
		colAssigned: t('access_col_assigned'),
		colStatus: t('access_col_status'),
		colResources: t('access_col_resources'),
		colExpires: t('access_col_expires'),
		unassigned: t('access_unassigned'),
		never: t('access_never'),
		emptyResources: '—',
		statusActive: t('access_status_active'),
		statusPaused: t('access_status_paused'),
		statusRevoked: t('access_status_revoked'),
		createdTitle: t('manage_access_created'),
		editKey: t('manage_access_edit_key'),
		newKeyTitle: t('manage_access_new_title'),
		createdDescription: t('manage_access_created_desc'),
		editDescription: t('manage_access_edit_desc'),
		createDescription: t('manage_access_create_desc')
	};
}

export function accessKeyEditorCopy(t: T) {
	return {
		back: t('access_grant_back'),
		titleCreate: t('access_title_create'),
		titleEditGrant: t('access_title_edit_grant'),
		titleEditKey: t('access_title_edit_key'),
		descriptionResult: t('access_desc_result'),
		descriptionCreate: t('access_desc_create'),
		descriptionEditGrant: t('access_desc_edit_grant'),
		descriptionEditKey: t('access_desc_edit_key'),
		creating: t('access_creating'),
		saving: t('access_saving'),
		createKey: t('access_create_key'),
		saveChanges: t('access_save_changes'),
		personStep: t('access_person_step'),
		personStepOptional: t('access_person_step_optional'),
		personLockedDescription: t('access_person_locked'),
		personCreateDescription: t('access_person_create_desc'),
		personEditDescription: t('access_person_edit_desc'),
		person: t('access_person'),
		noPersonUnassigned: t('access_no_person'),
		unassigned: t('access_unassigned'),
		clear: t('access_clear'),
		change: t('access_change'),
		choosePerson: t('access_choose_person'),
		newPerson: t('access_new_person'),
		selectKeyStep: t('access_select_key_step'),
		selectKeyDescription: t('access_select_key_desc'),
		noKeys: t('access_no_keys'),
		keysAria: t('access_tab_keys'),
		resourceOne: t('access_resource_one'),
		resourceMany: t('access_resource_many'),
		keyStep: t('access_key_step'),
		issuedKey: t('access_issued'),
		accessKey: t('access_key'),
		assignedTo: t('access_assigned_to'),
		assignedToBefore: t('access_assigned_to_before'),
		assignedToAfter: '',
		copied: t('access_copied_short'),
		copyKey: t('access_copy_key'),
		done: t('access_done'),
		selectResourcesStep: t('access_resources_step'),
		selectResourcesDescription: t('access_resources_desc'),
		durationStep: t('access_duration_step'),
		durationAria: t('access_duration_aria'),
		lifetime: t('access_lifetime'),
		setExpiration: t('access_set_expiry'),
		expiresOn: t('access_expires_on'),
		reasonStep: t('access_reason_step'),
		reason: t('access_reason'),
		reasonPlaceholder: t('access_reason_ph'),
		summaryAria: t('access_summary'),
		summary: t('access_summary'),
		resourceSelectedOne: t('access_selected_one'),
		resourceSelectedMany: t('access_selected_many'),
		lifetimeAccess: t('access_lifetime_access'),
		expires: t('access_expires_on_date'),
		setExpirationDate: t('access_set_expiration_date'),
		unassignedKey: t('access_unassigned_key'),
		keySummary: t('access_key_summary'),
		choosePersonTitle: t('access_choose_person'),
		choosePersonDescription: t('access_choose_person_desc'),
		searchPerson: t('access_search_name_email'),
		noContacts: t('access_no_contacts'),
		noContactsMatch: t('access_no_contacts_match'),
		enterAsNewContact: t('access_enter_new')
	};
}

export function audienceCreateSheetCopy(t: T) {
	return {
		title: t('audience_new'),
		description: t('audience_new_desc'),
		invalidEmail: t('audience_email_invalid'),
		email: t('audience_email'),
		emailPlaceholder: t('audience_email_placeholder'),
		emailAria: t('audience_email_aria'),
		name: t('audience_name_optional'),
		namePlaceholder: t('audience_name_placeholder'),
		nameAria: t('audience_name_aria'),
		cancel: t('cancel'),
		saving: t('manage_saving'),
		createPerson: t('audience_create_person')
	};
}

export function accessKeyEditorSheetCopy(t: T) {
	return {
		editAccess: t('access_title_edit_grant'),
		editKey: t('access_title_edit_key'),
		descriptionEditGrant: t('access_sheet_edit_grant_desc'),
		descriptionEditKey: t('access_sheet_edit_key_desc')
	};
}

export function manageStoreCopy(t: T) {
	return {
		title: t('manage_store'),
		manage: t('manage'),
		breadcrumb: t('manage_store'),
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search'),
		sectionTitle: t('store_products'),
		sectionDescription: t('manage_store_section_desc'),
		newProduct: t('manage_store_new'),
		loading: t('manage_store_loading'),
		empty: t('store_empty')
	};
}

export function storeProductSheetCopy(t: T) {
	return {
		productFallback: t('store_col_product'),
		description: t('store_edit_desc'),
		productInformation: t('store_info'),
		coverImage: t('store_cover'),
		cover: t('store_create_cover'),
		changeCover: t('store_create_change_cover'),
		uploadCover: t('store_create_upload_cover'),
		coverClear: t('store_create_cover_clear'),
		noCoverSelected: t('store_create_no_cover'),
		chooseCover: t('store_create_choose_cover'),
		productName: t('store_name'),
		productDescription: t('store_description'),
		pricingAria: t('store_pricing'),
		pricing: t('store_pricing'),
		interval: t('store_interval'),
		monthly: t('store_monthly'),
		yearly: t('store_yearly'),
		price: t('store_create_price'),
		resourcesAria: t('store_included'),
		includedResources: t('store_included'),
		grantAll: t('store_grant_all'),
		noScopes: t('store_no_scopes'),
		providersAria: t('store_providers'),
		paymentProviders: t('store_providers'),
		providersHint: t('store_listings_hint'),
		noProviders: t('store_no_listings'),
		close: t('store_close'),
		saving: t('manage_saving'),
		saveChanges: t('access_save_changes'),
		notFound: t('store_not_found'),
		billingOneTime: t('store_billing_one_time'),
		billingRecurring: t('store_billing_recurring'),
		billingFree: t('store_billing_free'),
		syncSynced: t('store_sync_synced'),
		syncPending: t('store_sync_pending'),
		syncFailed: t('store_sync_failed'),
		syncNotConnected: t('store_sync_not_connected'),
		pageOne: t('manage_forms_one_page'),
		pageMany: t('manage_forms_n_pages'),
		thisProject: t('manage_resources_this_project'),
		notInProject: t('manage_resources_not_in_project')
	};
}

export function campaignProgressSheetCopy(t: T) {
	return {
		campaignFallback: t('campaigns_fallback'),
		liveProgress: t('campaigns_live_progress'),
		statusSending: t('campaigns_status_sending'),
		statusDelivered: t('campaigns_status_delivered'),
		statusFailed: t('campaigns_status_failed'),
		statusPaused: t('campaigns_status_paused'),
		statusDraft: t('campaigns_status_draft'),
		subject: t('campaigns_subject'),
		audience: t('campaigns_audience'),
		from: t('campaigns_from'),
		failed: t('campaigns_test_failed'),
		notFound: t('campaigns_not_found'),
		loading: t('campaigns_detail_loading')
	};
}

export function addSendingAddressDialogCopy(t: T) {
	return {
		title: t('sender_title'),
		description: t('sender_desc'),
		domainReadyBefore: t('sender_domain'),
		domainReadyMiddle: t('sender_domain_ready_middle'),
		domainReadyAfter: t('sender_domain_ready_after'),
		defaultMailbox: 'newsletter',
		mailboxName: t('sender_mailbox'),
		displayName: t('sender_display'),
		replyTo: t('sender_reply_optional'),
		replyToPlaceholder: t('sender_email_placeholder'),
		fromAddress: t('sender_from'),
		back: t('sender_back'),
		useAddress: t('sender_use')
	};
}

export function workspaceSplitCopy(t: T) {
	return {
		railLabel: t('workspace_rail'),
		collapseLabel: t('workspace_hide'),
		expandLabel: t('workspace_show'),
		resizePanels: t('workspace_resize'),
		resizeTitle: t('workspace_resize_hint'),
		railCollapsed: t('workspace_collapsed')
	};
}

export function deployPreviewPanelCopy(t: T) {
	return {
		title: t('preview_live_app'),
		previewAria: t('preview_deploy'),
		editPage: t('preview_edit'),
		dropFiles: t('preview_drop'),
		desktopPreview: t('preview_desktop'),
		mobilePreview: t('preview_mobile'),
		previewViews: t('preview_views'),
		version: t('preview_version'),
		live: t('preview_live'),
		sourceAria: t('preview_source'),
		phoneModel: t('preview_phone_model'),
		frameTitle: t('preview_deploy'),
		browserFrame: t('preview_browser_frame'),
		phoneFrame: t('preview_phone_frame'),
		resizePreview: t('preview_resize')
	};
}

export function buildProgressCopy(t: T) {
	return {
		failed: t('build_failed'),
		building: t('build_building'),
		publishDescription: t('build_publish_desc'),
		previewDescription: t('build_preview_desc')
	};
}

export function emailPreviewPanelCopy(t: T) {
	return {
		previewAria: t('email_preview_aria'),
		chromeHint: t('email_preview_chrome'),
		from: t('campaigns_from'),
		to: t('email_preview_to'),
		untitled: t('email_preview_untitled'),
		emptyText: t('campaigns_preview_need'),
		previewFailed: t('campaigns_preview_failed'),
		buildingPreview: t('email_preview_building'),
		buildingDescription: t('email_preview_building_desc'),
		frameTitle: t('email_preview_frame')
	};
}

export function campaignSendProgressCopy(t: T) {
	return {
		title: t('campaigns_sending_title'),
		working: t('campaigns_send_working'),
		statsAria: t('campaigns_send_stats'),
		sent: t('campaigns_col_sent'),
		delivered: t('campaigns_send_delivered'),
		failed: t('campaigns_send_failed'),
		sendingQueued: t('campaigns_send_queued'),
		deliveredHint: t('campaigns_send_delivered_hint'),
		failedHint: t('campaigns_send_failed_hint'),
		progressAria: t('campaigns_send_progress'),
		statusComplete: t('log_status_complete'),
		statusSkipped: t('log_status_skipped'),
		statusRunning: t('log_status_running'),
		statusFailedStep: t('log_status_failed'),
		statusPending: t('log_status_pending')
	};
}

export function managePanelChrome(t: T, breadcrumbKey: string, back = true) {
	return {
		title: t(breadcrumbKey),
		showIntro: false,
		showSearch: false,
		breadcrumbs: back
			? [{ label: t('manage') }, { label: t(breadcrumbKey) }]
			: [{ label: t(breadcrumbKey) }],
		closeLabel: t('manage_close'),
		searchPlaceholder: t('manage_search')
	};
}
