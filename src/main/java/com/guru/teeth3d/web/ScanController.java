package com.guru.teeth3d.web;

import com.guru.teeth3d.model.ScanFile;
import com.guru.teeth3d.service.StorageService;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

import java.net.URI;
import java.util.List;

@RestController
@RequestMapping("/api/scans")
public class ScanController {

	private final StorageService storageService;

	public ScanController(StorageService storageService) {
		this.storageService = storageService;
	}

	@PostMapping
	public ResponseEntity<ScanFileDto> upload(@RequestParam("file") MultipartFile file) {
		ScanFile saved = storageService.store(file);
		ScanFileDto dto = ScanFileDto.from(saved);
		URI location = ServletUriComponentsBuilder
				.fromCurrentRequestUri()
				.path("/{id}")
				.buildAndExpand(saved.getId())
				.toUri();
		return ResponseEntity.created(location).body(dto);
	}

	@GetMapping
	public List<ScanFileDto> list() {
		return storageService.listAll().stream().map(ScanFileDto::from).toList();
	}

	@GetMapping("/{id}")
	public ScanFileDto metadata(@PathVariable Long id) {
		return ScanFileDto.from(storageService.getMetadata(id));
	}

	/** Streams the raw model bytes for the Three.js loader to fetch. */
	@GetMapping("/{id}/file")
	public ResponseEntity<Resource> file(@PathVariable Long id) {
		ScanFile meta = storageService.getMetadata(id);
		Resource resource = storageService.loadAsResource(id);
		return ResponseEntity.ok()
				.contentType(MediaType.APPLICATION_OCTET_STREAM)
				.header(HttpHeaders.CONTENT_DISPOSITION,
						"inline; filename=\"" + meta.getOriginalName() + "\"")
				.body(resource);
	}

	@DeleteMapping("/{id}")
	public ResponseEntity<Void> delete(@PathVariable Long id) {
		storageService.delete(id);
		return ResponseEntity.noContent().build();
	}
}
